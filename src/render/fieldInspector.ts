import type { Ball } from '../sim/ball';
import { CELL_FREE, CELL_PINNED, CELL_VOID } from '../sim/layout';
import { GEL } from '../sim/materials';
import { COURANT_LIMIT, type Membrane, type SurfaceSample } from '../sim/membrane';

const MODES = ['height', 'velocity', 'layout'] as const;
export type InspectorMode = (typeof MODES)[number];

/** Value that maps to full colour in each mode. */
const FULL_SCALE: Record<InspectorMode, number> = { height: 0.6, velocity: 5, layout: 1 };
const UNIT: Record<InspectorMode, string> = { height: 'm', velocity: 'm/s', layout: '' };

export interface InspectorStats {
  tick: number;
  time: number;
  /** Average cost of one simulation step in milliseconds. */
  stepMs: number;
  /** Frames per second, averaged over the last couple of seconds. */
  fps: number;
  /** Longest recent frame in milliseconds. */
  worstFrameMs: number;
  /** Time the game's own code takes per frame, in milliseconds. */
  scriptMs: number;
  /** Share of full resolution being rendered. */
  renderScale: number;
  paused: boolean;
  /** Surface values under the cursor, if it is over the membrane. */
  probe: (SurfaceSample & { x: number; z: number }) | null;
  player: Ball;
}

/**
 * A debug panel that shows the solver's arrays directly, one pixel per node,
 * with no shading in between. If a wave shows up here it exists in the
 * simulation; if it only shows up in the 3D view it would be a rendering bug.
 */
export class FieldInspector {
  private readonly panel: HTMLElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private readonly readout: HTMLElement;
  private readonly caption: HTMLElement;
  private mode: InspectorMode = 'height';
  private shown = false;

  constructor(
    parent: HTMLElement,
    private readonly membrane: Membrane,
  ) {
    this.panel = document.createElement('section');
    this.panel.className = 'inspector';
    this.panel.hidden = true;

    this.caption = document.createElement('header');
    this.panel.append(this.caption);

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = membrane.size;
    this.context = canvas.getContext('2d')!;
    this.image = this.context.createImageData(membrane.size, membrane.size);
    this.panel.append(canvas);

    this.readout = document.createElement('pre');
    this.panel.append(this.readout);

    parent.append(this.panel);
    this.updateCaption();
  }

  get visible(): boolean {
    return this.shown;
  }

  toggle(): void {
    this.shown = !this.shown;
    this.panel.hidden = !this.shown;
  }

  cycleMode(): void {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    this.updateCaption();
  }

  update(stats: InspectorStats): void {
    if (!this.shown) return;
    this.paint();
    this.readout.textContent = this.describe(stats);
  }

  private updateCaption(): void {
    const scale = FULL_SCALE[this.mode];
    const range = this.mode === 'layout' ? 'rubber / gel / pinned' : `±${scale} ${UNIT[this.mode]}`;
    this.caption.textContent = `FIELD · ${this.mode.toUpperCase()} · ${range}`;
  }

  private paint(): void {
    const { cells, materials, height, velocity } = this.membrane;
    const pixels = this.image.data;
    const values = this.mode === 'velocity' ? velocity : height;
    const scale = FULL_SCALE[this.mode];

    for (let i = 0, o = 0; i < cells.length; i++, o += 4) {
      const cell = cells[i];
      let r = 0;
      let g = 0;
      let b = 0;

      if (cell === CELL_PINNED) {
        r = 70;
        g = 82;
        b = 98;
      } else if (cell === CELL_FREE && this.mode === 'layout') {
        const gel = materials[i] === GEL;
        r = gel ? 120 : 14;
        g = gel ? 60 : 70;
        b = gel ? 200 : 120;
      } else if (cell === CELL_FREE) {
        // Blue below rest, red above, black at rest.
        const t = Math.max(-1, Math.min(1, values[i] / scale));
        const strength = Math.abs(t);
        r = 8 + (t > 0 ? 247 : 12) * strength;
        g = 10 + (t > 0 ? 80 : 150) * strength;
        b = 18 + (t > 0 ? 42 : 237) * strength;
      }

      pixels[o] = r;
      pixels[o + 1] = g;
      pixels[o + 2] = b;
      pixels[o + 3] = cell === CELL_VOID ? 0 : 255;
    }
    this.context.putImageData(this.image, 0, 0);
  }

  private describe(stats: InspectorStats): string {
    const energy = this.membrane.energy();
    const lines = [
      `tick     ${stats.tick}${stats.paused ? '  (paused)' : ''}`,
      `time     ${stats.time.toFixed(2)} s`,
      `fps      ${stats.fps.toFixed(0)}  (worst frame ${stats.worstFrameMs.toFixed(1)} ms)`,
      `script   ${stats.scriptMs.toFixed(2)} ms per frame`,
      `render   ${Math.round(stats.renderScale * 100)}% resolution`,
      `step     ${stats.stepMs.toFixed(3)} ms`,
      `courant  ${this.membrane.courant.toFixed(3)} / ${COURANT_LIMIT.toFixed(3)}`,
      `energy   ${energy.total.toFixed(1)} J`,
      `         motion  ${energy.kinetic.toFixed(1)}`,
      `         stretch ${energy.potential.toFixed(1)}`,
      `peak     ${this.membrane.peakHeight().toFixed(3)} m`,
    ];

    const probe = stats.probe;
    if (probe) {
      const slope = Math.hypot(probe.slopeX, probe.slopeZ);
      lines.push(
        `probe    x ${signed(probe.x, 2)}  z ${signed(probe.z, 2)}`,
        `         height ${signed(probe.height, 3)} m`,
        `         speed  ${signed(probe.velocity, 3)} m/s`,
        `         slope  ${slope.toFixed(3)}`,
      );
    } else {
      lines.push('probe    -');
    }

    const ball = stats.player;
    lines.push(
      `ball     ${ball.grounded ? 'on the surface' : 'in the air'}`,
      `         speed   ${ball.speed.toFixed(2)} m/s`,
      `         support ${ball.support.toFixed(0)} N`,
      `         sunk    ${(ball.depth * 100).toFixed(1)} cm`,
    );
    return lines.join('\n');
  }
}

function signed(value: number, digits: number): string {
  return (value >= 0 ? '+' : '') + value.toFixed(digits);
}
