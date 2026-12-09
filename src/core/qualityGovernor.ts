/** Share of full resolution at each level. */
export const QUALITY_STEPS: readonly number[] = [1, 0.85, 0.72, 0.6, 0.5];

// About a second and a half at 60 fps.
const WINDOW = 90;
// Frames ignored after a change, while the new resolution settles.
const SETTLE = 30;
// Longer than this is a pause (a hidden tab), not a slow frame.
const PAUSE_MS = 250;
// Clean windows in a row before trying a higher level again.
const PATIENCE = 8;

/** 'high' and 'low' hold the resolution at either end. 'auto' lets it follow the frame rate. */
export type QualityMode = 'auto' | 'high' | 'low';

/**
 * Lowers the render resolution when frames run slow and raises it again carefully. It acts
 * on whole windows of frames, never on one bad frame, and backs off each time raising fails.
 */
export class QualityGovernor {
  /** Index into `QUALITY_STEPS`. */
  level = 0;
  mode: QualityMode = 'auto';

  private readonly slowMs: number;
  private sum = 0;
  private frames = 0;
  private settle = 0;
  private cleanWindows = 0;
  private patience = PATIENCE;
  private onTrial = false;

  /** @param floorFps resolution drops if the game runs slower than this */
  constructor(floorFps = 57) {
    this.slowMs = 1000 / floorFps;
  }

  get scale(): number {
    return QUALITY_STEPS[this.level];
  }

  /** Going back to 'auto' carries on from the level it was held at. */
  setMode(mode: QualityMode): void {
    this.mode = mode;
    // Frames counted under the old mode say nothing about the new one.
    this.sum = 0;
    this.frames = 0;
    this.cleanWindows = 0;
    this.onTrial = false;
    if (mode === 'high') this.change(0);
    if (mode === 'low') this.change(QUALITY_STEPS.length - 1);
  }

  /** Returns true if the level has just changed. */
  observe(ms: number): boolean {
    if (this.mode !== 'auto' || ms > PAUSE_MS) return false;
    if (this.settle > 0) {
      this.settle--;
      return false;
    }

    this.sum += ms;
    if (++this.frames < WINDOW) return false;

    const average = this.sum / this.frames;
    this.sum = 0;
    this.frames = 0;

    if (average > this.slowMs) {
      this.cleanWindows = 0;
      // If this was a trial of a higher level, it failed: wait much longer before the next.
      if (this.onTrial) this.patience = Math.min(this.patience * 2, 64);
      this.onTrial = false;
      return this.change(this.level + 1);
    }

    this.onTrial = false;
    if (this.level > 0 && ++this.cleanWindows >= this.patience) {
      this.cleanWindows = 0;
      this.onTrial = true;
      return this.change(this.level - 1);
    }
    return false;
  }

  private change(level: number): boolean {
    const clamped = Math.max(0, Math.min(QUALITY_STEPS.length - 1, level));
    if (clamped === this.level) return false;
    this.level = clamped;
    this.settle = SETTLE;
    return true;
  }
}
