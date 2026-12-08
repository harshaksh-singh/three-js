import type { Director, Phase } from '../sim/director';
import type { EnemyKind } from '../sim/enemy';
import { PLAYER } from '../sim/player';
import type { Simulation } from '../sim/simulation';

/** Seconds a banner stays on screen. Matches the animation in the stylesheet. */
const BANNER_TIME = 2.4;

const BOSS_NAMES: Partial<Record<EnemyKind, string>> = {
  warden: 'The Warden',
  tyrant: 'The Tyrant',
};

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`missing #${id} in the page`);
  return element;
}

/** Makes sure a row holds exactly `count` pips and marks all but the first `lit` as spent. */
function setPips(row: HTMLElement, count: number, lit: number): void {
  while (row.children.length < count) row.append(document.createElement('i'));
  while (row.children.length > count) row.lastElementChild!.remove();
  Array.from(row.children).forEach((pip, index) => pip.classList.toggle('spent', index >= lit));
}

/**
 * Everything drawn over the game in HTML: lives, energy, round, the boss's
 * plates, banners between rounds, the pause notice and the start and end
 * screens. It only reads the simulation.
 */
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

  private lastPhase: Phase | null = null;
  private lastLives = 0;
  private bannerLeft = 0;

  update(sim: Simulation, director: Director, dt: number): void {
    const phase = director.phase;
    const playing = phase === 'intro' || phase === 'fight' || phase === 'cleared';
    const round = director.rounds[director.round];

    setPips(this.lives, director.startingLives, director.lives);

    // Red when there is not enough left for even a tap of a stomp.
    this.energy.style.transform = `scaleX(${sim.player.energy.toFixed(3)})`;
    this.energy.parentElement!.classList.toggle('low', sim.player.energy < PLAYER.stompBase);

    this.round.textContent = playing
      ? `Round ${director.round + 1} / ${director.rounds.length} · ${round.title}`
      : '';
    this.left.textContent = playing ? `Enemies ${sim.enemies.length + director.waiting}` : '';
    this.broken.textContent = String(sim.shattered);
    this.ringOuts.textContent = String(sim.ringOuts);

    const boss = playing ? director.boss(sim) : null;
    this.boss.hidden = boss === null;
    if (boss) {
      this.bossName.textContent = BOSS_NAMES[boss.kind] ?? '';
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

    for (const option of Array.from(this.difficulty.children)) {
      const level = (option as HTMLElement).dataset.level;
      option.classList.toggle('chosen', level === director.difficulty);
    }

    if (this.bannerLeft > 0) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) this.banner.classList.remove('shown');
    }
  }

  /** Shows whether sound is switched off. */
  setMuted(muted: boolean): void {
    this.sound.textContent = muted ? 'Sound off' : 'Sound on';
    this.sound.classList.toggle('off', muted);
  }

  /** Shows or hides the notice that the game is paused. */
  setPaused(paused: boolean): void {
    this.paused.hidden = !paused;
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
    if (!visible) return;

    const tally = `${sim.shattered} broken · ${sim.ringOuts} knocked off`;
    if (phase === 'ready') {
      this.screenTitle.textContent = 'TAUT';
      this.screenText.textContent =
        'Hold stomp and a ring grows on the floor. Let go, and the shockwave blasts every ' +
        'enemy inside the ring. Nothing else can break them. Enemies flash white before ' +
        'they ram: move, or be knocked through a gap in the rim.';
      this.screenPrompt.textContent = 'Press Enter to start';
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
