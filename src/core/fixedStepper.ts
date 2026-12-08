/** Turns uneven frame times into a whole number of fixed steps, carrying the remainder over. */
export class FixedStepper {
  private carry = 0;

  /** @param maxSteps beyond this many per frame the game slows down, so a stall cannot snowball */
  constructor(
    readonly dt: number,
    readonly maxSteps = 8,
  ) {
    if (!(dt > 0)) throw new Error(`step length must be positive, got ${dt}`);
  }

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

  /** How far the present is between the last step and the next, 0 to 1. Used to blend drawing. */
  get alpha(): number {
    return Math.min(this.carry / this.dt, 1);
  }

  reset(): void {
    this.carry = 0;
  }
}
