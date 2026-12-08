/** Render resolution at each quality level, as a share of full resolution. */
export const QUALITY_STEPS: readonly number[] = [1, 0.85, 0.72, 0.6, 0.5];

/** Frames looked at before deciding anything. About a second and a half at 60 fps. */
const WINDOW = 90;
/** Frames ignored after a change, while the new resolution settles in. */
const SETTLE = 30;
/** A frame longer than this is a pause (a hidden tab, a debugger), not a slow frame. */
const PAUSE_MS = 250;
/** Clean windows in a row needed before trying a higher level again. */
const PATIENCE = 8;

/**
 * Lowers the render resolution when the machine cannot hold the target
 * frame rate, and carefully raises it again when it can.
 *
 * It only ever acts on a whole window of frames, never on one bad frame, and
 * it remembers when raising the resolution failed so that it does not keep
 * trying and causing the very stutter it is there to prevent.
 */
export class QualityGovernor {
  /** Index into `QUALITY_STEPS`. 0 is full resolution. */
  level = 0;

  private readonly slowMs: number;
  private sum = 0;
  private frames = 0;
  private settle = 0;
  private cleanWindows = 0;
  private patience = PATIENCE;
  private onTrial = false;

  /** @param floorFps the frame rate to defend; resolution drops if the game runs slower */
  constructor(floorFps = 57) {
    this.slowMs = 1000 / floorFps;
  }

  /** The share of full resolution to render at. */
  get scale(): number {
    return QUALITY_STEPS[this.level];
  }

  /**
   * Takes one frame time.
   *
   * @returns true if the level has just changed and the resolution should be updated
   */
  observe(ms: number): boolean {
    if (ms > PAUSE_MS) return false;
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
