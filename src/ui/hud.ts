import { POINTS, type Director, type Phase } from '../sim/director';
import type { EnemyKind } from '../sim/enemy';
import type { SimEvent } from '../sim/events';
import { PLAYER } from '../sim/player';
import type { Simulation } from '../sim/simulation';
import { LESSONS, type Training } from '../sim/training';
import { UPGRADES } from '../sim/upgrades';
import type { ScoreEntry } from './scores';
import { SETTING_ROWS, describeSetting, type Settings } from './settings';

// Seconds. Matches the animation in the stylesheet.
const BANNER_TIME = 2.4;

const BOSS_NAMES: Partial<Record<EnemyKind, string>> = {
  warden: 'The Warden',
  tyrant: 'The Tyrant',
};

const CHAIN_NAMES: Record<number, string> = { 2: 'Double', 3: 'Triple', 4: 'Quadruple' };

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`missing #${id} in the page`);
  return element;
}

/** Writes only when the text differs, so an unchanged HUD costs nothing. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

const pipState = new WeakMap<HTMLElement, string>();

function setPips(row: HTMLElement, count: number, lit: number): void {
  const state = `${count}:${lit}`;
  if (pipState.get(row) === state) return;
  pipState.set(row, state);
  while (row.children.length < count) row.append(document.createElement('i'));
  while (row.children.length > count) row.lastElementChild!.remove();
  Array.from(row.children).forEach((pip, index) => pip.classList.toggle('spent', index >= lit));
}

/** Everything drawn over the game in HTML. It only reads the simulation. */
export class Hud {
  private readonly lives = byId('lives');
  private readonly energy = byId('energy');
  private readonly round = byId('round');
  private readonly left = byId('left');
  private readonly broken = byId('stat-broken');
  private readonly ringOuts = byId('stat-ringouts');
  private readonly boss = byId('boss');
  private readonly bossName = byId('boss-name');
  private readonly bossPlates = byId('boss-plates');
  private readonly banner = byId('banner');
  private readonly paused = byId('paused');
  private readonly screen = byId('screen');
  private readonly screenTitle = byId('screen-title');
  private readonly screenText = byId('screen-text');
  private readonly screenPrompt = byId('screen-prompt');
  private readonly help = byId('help');
  private readonly difficulty = byId('difficulty');
  private readonly sound = byId('sound');
  private readonly score = byId('stat-score');
  private readonly upgrade = byId('upgrade');
  private readonly upgradeList = byId('upgrade-list');
  private readonly scores = byId('scores');
  private readonly arenaPick = byId('arena');
  private readonly arenaName = byId('arena-name');
  private readonly arenaBlurb = byId('arena-blurb');
  private readonly settings = byId('settings');
  private readonly settingsList = byId('settings-list');
  private readonly root = byId('hud');
  private readonly training = byId('training');
  private readonly trainingStep = byId('training-step');
  private readonly trainingTitle = byId('training-title');
  private readonly trainingText = byId('training-text');
  private readonly trainingBar = byId('training-bar');
  private shownChoices = '';
  private shownProgress = -1;

  private shownEnergy = -1;
  private shownDifficulty = '';
  private lastPhase: Phase | null = null;
  private lastLives = 0;
  private bannerLeft = 0;

  update(sim: Simulation, director: Director, dt: number): void {
    const phase = director.phase;
    const playing =
      phase === 'intro' || phase === 'fight' || phase === 'cleared' || phase === 'upgrade';
    const round = director.rounds[director.round];

    // An upgrade can take lives above what the game started with.
    setPips(this.lives, Math.max(director.startingLives, director.lives), director.lives);
    setText(this.score, String(director.score));
    this.showChoices(director);

    // Red when there is not enough left for even a tap of a stomp.
    const energy = Math.round(sim.player.energy * 200) / 200;
    if (energy !== this.shownEnergy) {
      this.shownEnergy = energy;
      this.energy.style.transform = `scaleX(${energy})`;
      this.energy.parentElement!.classList.toggle('low', energy < PLAYER.stompBase);
    }

    setText(
      this.round,
      playing ? `Round ${director.round + 1} / ${director.rounds.length} · ${round.title}` : '',
    );
    setText(this.left, playing ? `Enemies ${sim.enemies.length + director.waiting}` : '');
    setText(this.broken, String(sim.shattered));
    setText(this.ringOuts, String(sim.ringOuts));

    const boss = playing ? director.boss(sim) : null;
    if (this.boss.hidden !== (boss === null)) this.boss.hidden = boss === null;
    if (boss) {
      setText(this.bossName, BOSS_NAMES[boss.kind] ?? '');
      setPips(this.bossPlates, boss.tuning.plates, boss.plates);
    }

    if (phase !== this.lastPhase) {
      if (phase === 'intro') {
        this.announce(round.boss ? 'Boss' : `Round ${director.round + 1}`, round.title);
      }
      if (phase === 'cleared') this.announce(round.boss ? 'Boss down' : 'Round cleared', '');
      this.showScreen(sim, director);
      this.lastPhase = phase;
      this.lastLives = director.lives;
    }
    if (director.lives < this.lastLives && director.lives > 0) {
      const left = director.lives === 1 ? 'Last life' : `${director.lives} lives left`;
      this.announce('You fell', left);
    }
    this.lastLives = director.lives;

    if (director.difficulty !== this.shownDifficulty) {
      this.shownDifficulty = director.difficulty;
      for (const option of Array.from(this.difficulty.children)) {
        const level = (option as HTMLElement).dataset.level;
        option.classList.toggle('chosen', level === director.difficulty);
      }
    }

    if (this.bannerLeft > 0) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) this.banner.classList.remove('shown');
    }
  }

  /** Shows the lesson that is running, or hides the panel when there is no training. */
  showTraining(training: Training | null): void {
    const on = training !== null;
    if (this.training.hidden === on) {
      this.training.hidden = !on;
      this.root.classList.toggle('in-training', on);
    }
    if (!training) return;

    const lesson = training.lesson;
    setText(
      this.trainingStep,
      lesson ? `Training ${training.index + 1} of ${LESSONS.length}` : 'Training done',
    );
    setText(this.trainingTitle, lesson ? lesson.title : 'Ready');
    setText(
      this.trainingText,
      lesson ? lesson.text : 'That is everything. Press Enter to start a game, or T to go back.',
    );

    const progress = lesson ? Math.round(training.progress * 100) / 100 : 1;
    if (progress !== this.shownProgress) {
      this.shownProgress = progress;
      this.trainingBar.style.transform = `scaleX(${progress})`;
    }
  }

  /** Puts a word on screen for the few events that deserve one. */
  react(event: SimEvent): void {
    if (event.type === 'parry') {
      this.announce('Parried', '');
    } else if (event.type === 'chain') {
      const extra = POINTS.chainBonus * (Math.min(event.count, POINTS.chainLimit) - 1);
      this.announce(
        CHAIN_NAMES[event.count] ?? `${event.count} in one wave`,
        `+${Math.round(extra * 100)}% score`,
      );
    } else if (event.type === 'breach') {
      this.announce('The rim breaks', 'There is a new gap to mind');
    }
  }

  /** Fills in the high-score table. `latest` marks the row just set, if any. */
  showScores(table: readonly ScoreEntry[], latest: number | null): void {
    this.scores.replaceChildren(
      ...table.map((entry, index) => {
        const row = document.createElement('li');
        if (index === latest) row.className = 'latest';
        const reached = entry.won ? 'cleared' : `round ${entry.round}`;
        const place = entry.arena ? `${entry.arena} · ` : '';
        for (const text of [
          `${index + 1}`,
          `${entry.score}`,
          `${place}${entry.difficulty} · ${reached}`,
          entry.date,
        ]) {
          const cell = document.createElement('span');
          cell.textContent = text;
          row.append(cell);
        }
        return row;
      }),
    );
  }

  showArena(name: string, blurb: string): void {
    setText(this.arenaName, name);
    setText(this.arenaBlurb, blurb);
  }

  setMuted(muted: boolean): void {
    this.sound.textContent = muted ? 'Sound off' : 'Sound on';
    this.sound.classList.toggle('off', muted);
  }

  setPaused(paused: boolean): void {
    this.paused.hidden = !paused;
  }

  /** Opens the settings panel, or redraws it. `selected` is the row the keys act on, from 0. */
  showSettings(settings: Settings, selected: number): void {
    this.settingsList.replaceChildren(
      ...SETTING_ROWS.map((row, index) => {
        const item = document.createElement('li');
        if (index === selected) item.className = 'selected';
        const label = document.createElement('span');
        label.textContent = row.label;
        const value = document.createElement('strong');
        value.textContent = describeSetting(settings, row.id);
        item.append(label, value);
        return item;
      }),
    );
    this.settings.hidden = false;
  }

  hideSettings(): void {
    this.settings.hidden = true;
  }

  private showChoices(director: Director): void {
    const offered = director.phase === 'upgrade';
    if (this.upgrade.hidden === offered) this.upgrade.hidden = !offered;

    const key = offered ? director.choices.join() : '';
    if (key === this.shownChoices) return;
    this.shownChoices = key;
    this.upgradeList.replaceChildren(
      ...director.choices.map((id, index) => {
        const upgrade = UPGRADES.find((candidate) => candidate.id === id)!;
        const card = document.createElement('li');
        const number = document.createElement('b');
        number.textContent = String(index + 1);
        const name = document.createElement('strong');
        const level = director.levels[id];
        name.textContent =
          upgrade.max > 1 ? `${upgrade.name} ${level + 1}/${upgrade.max}` : upgrade.name;
        const text = document.createElement('p');
        text.textContent = upgrade.text;
        card.append(number, name, text);
        return card;
      }),
    );
  }

  private announce(title: string, detail: string): void {
    this.banner.replaceChildren();
    const heading = document.createElement('strong');
    heading.textContent = title;
    this.banner.append(heading);
    if (detail) {
      const line = document.createElement('span');
      line.textContent = detail;
      this.banner.append(line);
    }
    // Restart the animation even if a banner is already showing.
    this.banner.classList.remove('shown');
    void this.banner.offsetWidth;
    this.banner.classList.add('shown');
    this.bannerLeft = BANNER_TIME;
  }

  private showScreen(sim: Simulation, director: Director): void {
    const phase = director.phase;
    const visible = phase === 'ready' || phase === 'won' || phase === 'lost';
    this.screen.hidden = !visible;
    this.help.hidden = phase !== 'ready';
    this.arenaPick.hidden = phase !== 'ready' && !director.over;
    if (!visible) return;

    const tally =
      `Score ${director.score}. ${sim.shattered} broken · ${sim.ringOuts} knocked off · ` +
      `${sim.parries} parried · best chain ${director.bestChain}`;
    if (phase === 'ready') {
      this.screenTitle.textContent = 'SLAMWAVE';
      this.screenText.textContent =
        'Hold stomp and a ring grows on the floor. Let go, and the shockwave blasts every ' +
        'enemy inside the ring. Nothing else can break them. Enemies flash white before ' +
        'they ram: move, or be knocked through a gap in the rim.';
      this.screenPrompt.textContent = 'Press Enter to start · T for training';
    } else if (phase === 'won') {
      this.screenTitle.textContent = 'Arena cleared';
      this.screenText.textContent = `All ${director.rounds.length} rounds survived. ${tally}.`;
      this.screenPrompt.textContent = 'Press Enter to play again';
    } else {
      this.screenTitle.textContent = 'Knocked out';
      this.screenText.textContent = `You reached round ${director.round + 1} of ${director.rounds.length}. ${tally}.`;
      this.screenPrompt.textContent = 'Press Enter to try again';
    }
  }
}
