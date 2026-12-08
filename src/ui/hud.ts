import { RULES, type Director, type Phase } from '../sim/director';
import { PLAYER } from '../sim/player';
import type { Simulation } from '../sim/simulation';

/** Seconds a banner stays on screen. Matches the animation in the stylesheet. */
const BANNER_TIME = 2.4;

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`missing #${id} in the page`);
  return element;
}

/**
 * Everything drawn over the game in HTML: lives, round, score, the banners
 * between rounds and the start and end screens. It only reads the simulation.
 */
export class Hud {
  private readonly lives = byId('lives');
  private readonly energy = byId('energy');
  private readonly round = byId('round');
  private readonly left = byId('left');
  private readonly broken = byId('stat-broken');
  private readonly ringOuts = byId('stat-ringouts');
  private readonly banner = byId('banner');
  private readonly screen = byId('screen');
  private readonly screenTitle = byId('screen-title');
  private readonly screenText = byId('screen-text');
  private readonly screenPrompt = byId('screen-prompt');
  private readonly help = byId('help');

  private lastPhase: Phase | null = null;
  private lastLives = RULES.lives;
  private bannerLeft = 0;

  constructor() {
    for (let n = 0; n < RULES.lives; n++) {
      this.lives.append(document.createElement('i'));
    }
  }

  update(sim: Simulation, director: Director, dt: number): void {
    const phase = director.phase;
    const playing = phase === 'intro' || phase === 'fight' || phase === 'cleared';

    this.lives.querySelectorAll('i').forEach((pip, index) => {
      pip.classList.toggle('spent', index >= director.lives);
    });
    // Red when there is not enough left for even a tap of a stomp.
    this.energy.style.transform = `scaleX(${sim.player.energy.toFixed(3)})`;
    this.energy.parentElement!.classList.toggle('low', sim.player.energy < PLAYER.stompBase);

    const round = director.rounds[director.round];
    this.round.textContent = playing
      ? `Round ${director.round + 1} / ${director.rounds.length} · ${round.title}`
      : '';
    this.left.textContent = playing ? `Enemies ${sim.enemies.length + director.waiting}` : '';
    this.broken.textContent = String(sim.shattered);
    this.ringOuts.textContent = String(sim.ringOuts);

    if (phase !== this.lastPhase) {
      if (phase === 'intro') this.announce(`Round ${director.round + 1}`, round.title);
      if (phase === 'cleared') this.announce('Round cleared', '');
      this.showScreen(sim, director);
      this.lastPhase = phase;
    }
    if (director.lives < this.lastLives && director.lives > 0) {
      const left = director.lives === 1 ? 'Last life' : `${director.lives} lives left`;
      this.announce('You fell', left);
    }
    this.lastLives = director.lives;

    if (this.bannerLeft > 0) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) this.banner.classList.remove('shown');
    }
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
        'The floor is your weapon. Stomp to send a shockwave through it and break ' +
        'everything that comes for you. Enemies flash white before they ram: get out ' +
        'of the way, or be knocked through a gap in the rim.';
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
