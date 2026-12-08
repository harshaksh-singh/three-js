/**
 * Recent frame times. The worst frame matters as much as the average: one long frame in
 * sixty is what reads as a stutter.
 */
export class FrameMeter {
  private readonly times: Float32Array;
  private next = 0;
  private filled = 0;

  constructor(size = 120) {
    this.times = new Float32Array(size);
  }

  add(ms: number): void {
    this.times[this.next] = ms;
    this.next = (this.next + 1) % this.times.length;
    this.filled = Math.min(this.filled + 1, this.times.length);
  }

  get count(): number {
    return this.filled;
  }

  /** Milliseconds. */
  get average(): number {
    if (this.filled === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.filled; i++) sum += this.times[i];
    return sum / this.filled;
  }

  /** Milliseconds. */
  get worst(): number {
    let worst = 0;
    for (let i = 0; i < this.filled; i++) worst = Math.max(worst, this.times[i]);
    return worst;
  }

  get fps(): number {
    const average = this.average;
    return average > 0 ? 1000 / average : 0;
  }
}
