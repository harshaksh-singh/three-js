/**
 * Turns uneven frame times into a whole number of fixed simulation steps.
 * Leftover time is carried over to the next frame.
 */
export class FixedStepper {
  private carry = 0;

  /**
   * @param dt length of one simulation step in seconds
   * @param maxSteps most steps to run in one frame; beyond that the game slows
   *   down instead of trying to catch up, so one long stall cannot snowball
   */
  constructor(
    readonly dt: number,
    readonly maxSteps = 8,
  ) {
    if (!(dt > 0)) throw new Error(`step length must be positive, got ${dt}`);
  }

  /** Adds `elapsed` seconds of real time and returns how many steps to run now. */
  advance(elapsed: number): number {
    if (!(elapsed > 0)) return 0;
    this.carry += elapsed;

    // The small bias stops rounding error from dropping a step when the frame
    // time is an exact multiple of dt.
    let steps = Math.floor(this.carry / this.dt + 1e-9);
    if (steps > this.maxSteps) {
      steps = this.maxSteps;
      this.carry = 0;
    } else {
      this.carry = Math.max(0, this.carry - steps * this.dt);
    }
    return steps;
  }

  /**
   * How far the present moment is between the last step taken and the next
   * one, from 0 to 1. Drawing with positions blended by this much keeps
   * motion even when the display and the simulation tick at different rates.
   */
  get alpha(): number {
    return Math.min(this.carry / this.dt, 1);
  }

  reset(): void {
    this.carry = 0;
  }
}
