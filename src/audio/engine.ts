import type { SimEvent } from '../sim/events';
import type { GameCue } from './cues';
import { midiToHz, notesAt, stepSeconds, type Mood, type Note, type Voice } from './score';

// Seconds of notes scheduled ahead of the audio clock.
const LOOKAHEAD = 0.14;
// Milliseconds between scheduler runs.
const TICK_MS = 25;
// Seconds within which the same sound will not start twice. Stops a crowd from clipping.
const REPEAT_GAP = 0.045;

const MUTE_KEY = 'slamwave.muted';

// Gain of each bus with its volume setting at full.
const MASTER_LEVEL = 0.9;
const EFFECTS_LEVEL = 0.8;
const MUSIC_LEVEL = 0.55;
// The music drops to this while the game is paused.
const PAUSED_MUSIC_LEVEL = 0.12;

// Loudness of each music layer per mood. Changing mood fades between these.
const LAYERS: Record<Mood, Record<Voice, number>> = {
  menu: { pad: 0.5, arp: 0.2, bass: 0, kick: 0, hat: 0, snare: 0 },
  fight: { pad: 0.36, arp: 0.2, bass: 0.36, kick: 0.6, hat: 0.2, snare: 0.3 },
  boss: { pad: 0.34, arp: 0.24, bass: 0.42, kick: 0.72, hat: 0.24, snare: 0.44 },
  over: { pad: 0.42, arp: 0, bass: 0, kick: 0, hat: 0, snare: 0 },
};

// Relative to a Roller. Bigger enemies sound lower and longer.
const HEFT: Record<string, number> = {
  roller: 1,
  hopper: 0.75,
  brute: 1.5,
  splitter: 1.25,
  mite: 0.55,
  warden: 2.2,
  tyrant: 2.6,
};

interface ToneOptions {
  type: OscillatorType;
  /** Hz. The pitch slides from one to the other. */
  from: number;
  to?: number;
  seconds: number;
  gain: number;
  attack?: number;
  pan?: number;
  /** Seconds from now. */
  delay?: number;
}

interface NoiseOptions {
  seconds: number;
  gain: number;
  filter: BiquadFilterType;
  /** Filter frequency in Hz. */
  from: number;
  to?: number;
  q?: number;
  attack?: number;
  pan?: number;
  delay?: number;
}

/** Each from 0 to 1. */
export interface Volumes {
  master: number;
  music: number;
  effects: number;
}

export interface AudioSnapshot {
  running: boolean;
  muted: boolean;
  volumes: Volumes;
  mood: Mood;
  played: Record<string, number>;
  steps: number;
  /** Loudest recent point of the output. 1 is the most a speaker can take. */
  peak: number;
}

/**
 * All of the game's sound, synthesised with the Web Audio API: no audio files. Browsers
 * only allow sound after a key press or click, so nothing exists until `unlock()` is called.
 */
export class AudioEngine {
  muted = false;

  private context: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private music!: GainNode;
  private echo!: DelayNode;
  private noise!: AudioBuffer;
  private layers = {} as Record<Voice, GainNode>;

  private meter: AnalyserNode | null = null;
  private meterData = new Float32Array(0);
  private chargeTone: OscillatorNode | null = null;
  private chargeGain!: GainNode;
  private rumbleGain!: GainNode;

  private shownCharge = 0;
  private shownRumble = 0;
  private mood: Mood = 'menu';
  private step = 0;
  private nextStepAt = 0;
  private paused = false;
  private volumes: Volumes = { master: 1, music: 1, effects: 1 };

  private readonly lastPlayed = new Map<string, number>();
  private readonly played: Record<string, number> = {};

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      // Storage can be unavailable (private windows, embedded pages). Sound still works.
    }
  }

  /** Must be called from a key press or click. Safe to call again. */
  unlock(): void {
    if (!this.context) this.build();
    if (this.context!.state === 'suspended') void this.context!.resume();
  }

  snapshot(): AudioSnapshot {
    return {
      running: this.context?.state === 'running',
      muted: this.muted,
      volumes: { ...this.volumes },
      mood: this.mood,
      played: { ...this.played },
      steps: this.step,
      peak: this.measurePeak(),
    };
  }

  toggleMute(): void {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // See the constructor.
    }
    if (this.context) {
      this.master.gain.setTargetAtTime(this.masterLevel(), this.context.currentTime, 0.02);
    }
  }

  /** Can be called before `unlock()`: the volumes are kept and used once there is sound. */
  setVolumes(volumes: Volumes): void {
    this.volumes = { master: volumes.master, music: volumes.music, effects: volumes.effects };
    if (!this.context) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(this.masterLevel(), now, 0.02);
    this.effects.gain.setTargetAtTime(this.effectsLevel(), now, 0.02);
    this.music.gain.setTargetAtTime(this.musicLevel(), now, 0.02);
  }

  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    if (!this.context) return;
    for (const voice of Object.keys(this.layers) as Voice[]) {
      this.layers[voice].gain.setTargetAtTime(LAYERS[mood][voice], this.context.currentTime, 0.35);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.context) return;
    this.music.gain.setTargetAtTime(this.musicLevel(), this.context.currentTime, 0.1);
    if (paused) {
      this.chargeGain.gain.setTargetAtTime(0, this.context.currentTime, 0.03);
      this.rumbleGain.gain.setTargetAtTime(0, this.context.currentTime, 0.05);
      this.shownCharge = 0;
      this.shownRumble = 0;
    }
  }

  /** The rising hum while a stomp charges. 0 silences it. */
  setCharge(charge: number): void {
    if (!this.context || !this.chargeTone || this.paused) return;
    // Called every frame; only bother the audio clock when the value has really moved.
    if (Math.abs(charge - this.shownCharge) < 0.01 && charge > 0 === this.shownCharge > 0) return;
    this.shownCharge = charge;
    const now = this.context.currentTime;
    this.chargeTone.frequency.setTargetAtTime(70 + 250 * charge, now, 0.03);
    this.chargeGain.gain.setTargetAtTime(charge > 0 ? 0.05 + 0.09 * charge : 0, now, 0.03);
  }

  /** The rumble of the floor, from the membrane's energy in joules. */
  setRumble(energy: number): void {
    if (!this.context || this.paused) return;
    const level = Math.min(0.2, Math.sqrt(Math.max(energy, 0)) / 420);
    if (Math.abs(level - this.shownRumble) < 0.004) return;
    this.shownRumble = level;
    this.rumbleGain.gain.setTargetAtTime(level, this.context.currentTime, 0.12);
  }

  private masterLevel(): number {
    return this.muted ? 0 : MASTER_LEVEL * this.volumes.master;
  }

  private effectsLevel(): number {
    return EFFECTS_LEVEL * this.volumes.effects;
  }

  private musicLevel(): number {
    return (this.paused ? PAUSED_MUSIC_LEVEL : MUSIC_LEVEL) * this.volumes.music;
  }

  private measurePeak(): number {
    if (!this.meter) return 0;
    this.meter.getFloatTimeDomainData(this.meterData);
    let peak = 0;
    for (const sample of this.meterData) peak = Math.max(peak, Math.abs(sample));
    return peak;
  }

  playEvent(event: SimEvent, pan = 0): void {
    const heft = 'kind' in event ? (HEFT[event.kind] ?? 1) : 1;
    switch (event.type) {
      case 'slam': {
        if (!this.begin('slam')) return;
        const power = 0.35 + 0.65 * event.strength;
        this.tone({ type: 'sine', from: 150, to: 34, seconds: 0.55, gain: 0.9 * power, pan });
        this.tone({ type: 'triangle', from: 90, to: 28, seconds: 0.7, gain: 0.45 * power, pan });
        this.hiss({ seconds: 0.4, gain: 0.5 * power, filter: 'lowpass', from: 2200, to: 180, pan });
        break;
      }
      case 'jump':
        if (!this.begin('jump')) return;
        this.tone({ type: 'sine', from: 190, to: 470, seconds: 0.13, gain: 0.26, pan });
        this.hiss({ seconds: 0.1, gain: 0.12, filter: 'bandpass', from: 900, to: 2400, pan });
        break;
      case 'dive':
        if (!this.begin('dive')) return;
        this.tone({ type: 'sawtooth', from: 700, to: 140, seconds: 0.22, gain: 0.14, pan });
        this.hiss({ seconds: 0.25, gain: 0.2, filter: 'bandpass', from: 3200, to: 500, q: 2, pan });
        break;
      case 'land': {
        if (!this.begin('land')) return;
        const power = 0.3 + 0.7 * event.strength;
        this.tone({ type: 'sine', from: 120, to: 40, seconds: 0.3, gain: 0.6 * power, pan });
        this.hiss({
          seconds: 0.18,
          gain: 0.3 * power,
          filter: 'lowpass',
          from: 1400,
          to: 200,
          pan,
        });
        break;
      }
      case 'anchor':
        if (!this.begin('anchor')) return;
        this.tone({
          type: 'square',
          from: event.on ? 110 : 70,
          to: event.on ? 55 : 120,
          seconds: 0.12,
          gain: 0.14,
          pan,
        });
        break;
      case 'hit':
        if (!this.begin('hit')) return;
        this.tone({ type: 'square', from: 320, to: 70, seconds: 0.28, gain: 0.3, pan });
        this.hiss({
          seconds: 0.22,
          gain: 0.5,
          filter: 'bandpass',
          from: 1800,
          to: 400,
          q: 1.2,
          pan,
        });
        break;
      case 'fall':
        if (!this.begin('fall')) return;
        this.tone({ type: 'sine', from: 620, to: 55, seconds: 1.1, gain: 0.3 });
        this.tone({ type: 'triangle', from: 310, to: 40, seconds: 1.1, gain: 0.16 });
        break;
      case 'spawn':
        if (!this.begin('spawn')) return;
        this.tone({
          type: 'sine',
          from: 260 / heft,
          to: 130 / heft,
          seconds: 0.16,
          gain: 0.1,
          pan,
        });
        break;
      case 'windup':
        // The warning: two sharp beeps, lower for bigger enemies.
        if (!this.begin('windup')) return;
        for (const delay of [0, 0.11]) {
          this.tone({ type: 'square', from: 1150 / heft, seconds: 0.06, gain: 0.13, pan, delay });
        }
        break;
      case 'dash':
        if (!this.begin('dash')) return;
        this.hiss({
          seconds: 0.35,
          gain: 0.22 * Math.min(heft, 1.8),
          filter: 'bandpass',
          from: 500,
          to: 2600,
          q: 3,
          pan,
        });
        break;
      case 'hop':
        if (!this.begin('hop')) return;
        this.tone({
          type: 'triangle',
          from: 330 / heft,
          to: 700 / heft,
          seconds: 0.14,
          gain: 0.14,
          pan,
        });
        break;
      case 'crack':
        if (!this.begin('crack')) return;
        this.hiss({ seconds: 0.09, gain: 0.5, filter: 'highpass', from: 3000, pan });
        this.tone({
          type: 'triangle',
          from: 1500 / heft,
          to: 700 / heft,
          seconds: 0.25,
          gain: 0.2,
          pan,
        });
        break;
      case 'shatter':
        if (!this.begin('shatter')) return;
        this.hiss({
          seconds: 0.3 + 0.12 * heft,
          gain: 0.45,
          filter: 'highpass',
          from: 1600 / heft,
          to: 5200,
          pan,
        });
        // A falling run of glassy pings.
        [0, 1, 2, 3].forEach((n) => {
          this.tone({
            type: 'sine',
            from: (1900 - n * 310) / heft,
            seconds: 0.2 + 0.05 * heft,
            gain: 0.16,
            pan,
            delay: n * 0.045,
          });
        });
        if (heft > 2) {
          this.tone({ type: 'sine', from: 110, to: 30, seconds: 1.1, gain: 0.8 });
        }
        break;
      case 'ringout':
        if (!this.begin('ringout')) return;
        this.tone({ type: 'sine', from: 520 / heft, to: 90 / heft, seconds: 0.5, gain: 0.14, pan });
        break;
      case 'tear':
        // Glass giving way: a sharp snap, then a thin ring that falls away.
        if (!this.begin('tear')) return;
        this.hiss({ seconds: 0.07, gain: 0.55, filter: 'highpass', from: 4200, pan });
        this.tone({ type: 'triangle', from: 2600, to: 1100, seconds: 0.22, gain: 0.2, pan });
        this.tone({ type: 'sine', from: 3300, seconds: 0.14, gain: 0.1, pan, delay: 0.03 });
        break;
      case 'block':
        if (!this.begin('block')) return;
        this.tone({ type: 'square', from: 180, to: 90, seconds: 0.14, gain: 0.2, pan });
        this.hiss({ seconds: 0.08, gain: 0.25, filter: 'lowpass', from: 900, pan });
        break;
      case 'parry':
        // Bright and rising, so it cannot be mistaken for being hit.
        if (!this.begin('parry')) return;
        this.tone({ type: 'triangle', from: 1400, to: 2100, seconds: 0.16, gain: 0.22, pan });
        this.tone({ type: 'square', from: 700, to: 1050, seconds: 0.1, gain: 0.08, pan });
        this.hiss({ seconds: 0.07, gain: 0.3, filter: 'highpass', from: 4000, pan });
        break;
      case 'chain': {
        // A step higher for each enemy the wave has taken.
        const pitch = 520 * Math.pow(1.19, Math.min(event.count, 6) - 2);
        this.tone({
          type: 'triangle',
          from: pitch,
          to: pitch * 1.5,
          seconds: 0.18,
          gain: 0.2,
          pan,
          delay: 0.05,
        });
        break;
      }
      case 'breach':
        if (!this.begin('breach')) return;
        this.tone({ type: 'sawtooth', from: 90, to: 30, seconds: 0.9, gain: 0.35, pan });
        this.hiss({ seconds: 0.7, gain: 0.5, filter: 'lowpass', from: 3000, to: 150, pan });
        break;
    }
  }

  playCue(cue: GameCue): void {
    if (!this.begin(cue)) return;
    const chime = (
      midi: number[],
      gap: number,
      seconds: number,
      type: OscillatorType = 'triangle',
    ) =>
      midi.forEach((note, n) =>
        this.tone({ type, from: midiToHz(note), seconds, gain: 0.2, delay: n * gap, attack: 0.01 }),
      );

    switch (cue) {
      case 'round':
        chime([62, 69], 0.12, 0.35);
        break;
      case 'boss':
        // A low, slow, dissonant swell.
        for (const note of [38, 39, 45]) {
          this.tone({
            type: 'sawtooth',
            from: midiToHz(note),
            seconds: 1.6,
            gain: 0.16,
            attack: 0.5,
          });
        }
        this.hiss({ seconds: 1.6, gain: 0.2, filter: 'lowpass', from: 200, to: 1400, attack: 0.6 });
        break;
      case 'cleared':
        chime([62, 65, 69, 74], 0.09, 0.4);
        break;
      case 'won':
        chime([62, 66, 69, 74, 78, 81], 0.13, 0.7);
        break;
      case 'lost':
        chime([62, 60, 57, 53, 50], 0.2, 0.7, 'sine');
        break;
      case 'pause':
        this.tone({ type: 'sine', from: 660, to: 440, seconds: 0.1, gain: 0.16 });
        break;
      case 'resume':
        this.tone({ type: 'sine', from: 440, to: 660, seconds: 0.1, gain: 0.16 });
        break;
      case 'select':
        this.tone({ type: 'triangle', from: 880, seconds: 0.05, gain: 0.14 });
        break;
    }
  }

  private build(): void {
    const context = new AudioContext();
    this.context = context;

    // Everything runs through a compressor, so a crowd of sounds cannot clip.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 6;
    limiter.connect(context.destination);

    // A tap on the final signal, for checking that there is sound and that it is not clipping.
    this.meter = context.createAnalyser();
    this.meter.fftSize = 2048;
    this.meterData = new Float32Array(this.meter.fftSize);
    limiter.connect(this.meter);

    this.master = context.createGain();
    this.master.gain.value = this.masterLevel();
    this.master.connect(limiter);

    this.effects = context.createGain();
    this.effects.gain.value = this.effectsLevel();
    this.effects.connect(this.master);

    this.music = context.createGain();
    this.music.gain.value = this.musicLevel();
    this.music.connect(this.master);

    // A short echo for the arpeggio, which is most of what makes it sound like a place.
    this.echo = context.createDelay(1);
    this.echo.delayTime.value = 0.28;
    const feedback = context.createGain();
    feedback.gain.value = 0.32;
    this.echo.connect(feedback).connect(this.echo);
    this.echo.connect(this.music);

    for (const voice of ['pad', 'bass', 'arp', 'kick', 'hat', 'snare'] as const) {
      const layer = context.createGain();
      layer.gain.value = LAYERS[this.mood][voice];
      layer.connect(this.music);
      if (voice === 'arp') layer.connect(this.echo);
      this.layers[voice] = layer;
    }

    // One second of white noise, reused for every hiss, hat and snare.
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    // The charge hum and the floor rumble run all the time, silent until asked for.
    this.chargeGain = context.createGain();
    this.chargeGain.gain.value = 0;
    const chargeFilter = context.createBiquadFilter();
    chargeFilter.type = 'lowpass';
    chargeFilter.frequency.value = 900;
    this.chargeTone = context.createOscillator();
    this.chargeTone.type = 'sawtooth';
    this.chargeTone.frequency.value = 70;
    this.chargeTone.connect(chargeFilter).connect(this.chargeGain).connect(this.effects);
    this.chargeTone.start();

    this.rumbleGain = context.createGain();
    this.rumbleGain.gain.value = 0;
    const rumbleFilter = context.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 90;
    const rumble = context.createBufferSource();
    rumble.buffer = this.noise;
    rumble.loop = true;
    rumble.connect(rumbleFilter).connect(this.rumbleGain).connect(this.effects);
    rumble.start();

    this.nextStepAt = context.currentTime + 0.1;
    window.setInterval(() => this.schedule(), TICK_MS);
  }

  private schedule(): void {
    const context = this.context;
    if (!context || context.state !== 'running') return;

    // After a long stall (a background tab) skip ahead instead of playing a burst of late notes.
    if (this.nextStepAt < context.currentTime - 0.2) this.nextStepAt = context.currentTime + 0.05;

    while (this.nextStepAt < context.currentTime + LOOKAHEAD) {
      const length = stepSeconds(this.mood);
      for (const note of notesAt(this.step, this.mood))
        this.playNote(note, this.nextStepAt, length);
      this.step++;
      this.nextStepAt += length;
    }
  }

  private playNote(note: Note, when: number, stepLength: number): void {
    const context = this.context!;
    const out = this.layers[note.voice];
    const seconds = note.steps * stepLength;

    switch (note.voice) {
      case 'pad': {
        // Two slightly detuned saws through a low filter: a soft, wide chord.
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 850;
        const gain = context.createGain();
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(0.11 * note.level, when + seconds * 0.25);
        gain.gain.setValueAtTime(0.11 * note.level, when + seconds * 0.75);
        gain.gain.linearRampToValueAtTime(0, when + seconds * 1.1);
        filter.connect(gain).connect(out);
        for (const detune of [-7, 7]) {
          const oscillator = context.createOscillator();
          oscillator.type = 'sawtooth';
          oscillator.frequency.value = midiToHz(note.midi);
          oscillator.detune.value = detune;
          oscillator.connect(filter);
          oscillator.start(when);
          oscillator.stop(when + seconds * 1.15);
        }
        break;
      }
      case 'bass': {
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(520, when);
        filter.frequency.exponentialRampToValueAtTime(140, when + seconds);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.5 * note.level, when);
        gain.gain.exponentialRampToValueAtTime(0.001, when + seconds * 0.95);
        const oscillator = context.createOscillator();
        oscillator.type = 'sawtooth';
        oscillator.frequency.value = midiToHz(note.midi);
        oscillator.connect(filter).connect(gain).connect(out);
        oscillator.start(when);
        oscillator.stop(when + seconds);
        break;
      }
      case 'arp': {
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.exponentialRampToValueAtTime(0.3 * note.level, when + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, when + Math.max(seconds, 0.16));
        const oscillator = context.createOscillator();
        oscillator.type = 'triangle';
        oscillator.frequency.value = midiToHz(note.midi);
        oscillator.connect(gain).connect(out);
        oscillator.start(when);
        oscillator.stop(when + Math.max(seconds, 0.16) + 0.02);
        break;
      }
      case 'kick': {
        const gain = context.createGain();
        gain.gain.setValueAtTime(note.level, when);
        gain.gain.exponentialRampToValueAtTime(0.001, when + 0.2);
        const oscillator = context.createOscillator();
        oscillator.frequency.setValueAtTime(150, when);
        oscillator.frequency.exponentialRampToValueAtTime(42, when + 0.12);
        oscillator.connect(gain).connect(out);
        oscillator.start(when);
        oscillator.stop(when + 0.22);
        break;
      }
      case 'hat':
        this.drumNoise(out, when, 0.035, 0.5 * note.level, 'highpass', 7000);
        break;
      case 'snare': {
        this.drumNoise(out, when, 0.14, 0.7 * note.level, 'bandpass', 1900);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.3 * note.level, when);
        gain.gain.exponentialRampToValueAtTime(0.001, when + 0.09);
        const oscillator = context.createOscillator();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(210, when);
        oscillator.frequency.exponentialRampToValueAtTime(140, when + 0.08);
        oscillator.connect(gain).connect(out);
        oscillator.start(when);
        oscillator.stop(when + 0.1);
        break;
      }
    }
  }

  private drumNoise(
    out: AudioNode,
    when: number,
    seconds: number,
    level: number,
    type: BiquadFilterType,
    frequency: number,
  ): void {
    const context = this.context!;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = context.createGain();
    gain.gain.setValueAtTime(level, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + seconds);
    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.connect(filter).connect(gain).connect(out);
    // Start somewhere different each time, so repeated hits do not sound identical.
    source.start(when, Math.random() * 0.5, seconds + 0.02);
  }

  /** Counts a sound and says whether it may start now. */
  private begin(name: string): boolean {
    const context = this.context;
    if (!context || context.state !== 'running') return false;
    const last = this.lastPlayed.get(name) ?? -1;
    if (context.currentTime - last < REPEAT_GAP) return false;
    this.lastPlayed.set(name, context.currentTime);
    this.played[name] = (this.played[name] ?? 0) + 1;
    return true;
  }

  /** A pitched sound that slides between two frequencies and fades out. */
  private tone(options: ToneOptions): void {
    const context = this.context!;
    const start = context.currentTime + (options.delay ?? 0);
    const end = start + options.seconds;
    const attack = options.attack ?? 0.004;

    const oscillator = context.createOscillator();
    oscillator.type = options.type;
    oscillator.frequency.setValueAtTime(Math.max(options.from, 1), start);
    if (options.to !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(options.to, 1), end);
    }

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(options.gain, 0.0002), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    oscillator.connect(gain);
    this.place(gain, options.pan ?? 0).connect(this.effects);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
  }

  /** A burst of noise whose filter sweeps between two frequencies. */
  private hiss(options: NoiseOptions): void {
    const context = this.context!;
    const start = context.currentTime + (options.delay ?? 0);
    const end = start + options.seconds;
    const attack = options.attack ?? 0.004;

    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;

    const filter = context.createBiquadFilter();
    filter.type = options.filter;
    filter.Q.value = options.q ?? 0.8;
    filter.frequency.setValueAtTime(options.from, start);
    if (options.to !== undefined) filter.frequency.exponentialRampToValueAtTime(options.to, end);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(options.gain, 0.0002), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    source.connect(filter).connect(gain);
    this.place(gain, options.pan ?? 0).connect(this.effects);
    source.start(start, Math.random() * 0.5);
    source.stop(end + 0.02);
  }

  private place(node: AudioNode, pan: number): AudioNode {
    if (pan === 0) return node;
    const panner = this.context!.createStereoPanner();
    panner.pan.value = pan;
    return node.connect(panner);
  }
}
