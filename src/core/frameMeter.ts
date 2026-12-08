/**
 * Keeps the last few frame times and answers questions about them: how fast
 * the game is running, and how bad the worst recent frame was. The worst
 * frame matters as much as the average, because one long frame in sixty is
 * what the eye reads as a stutter.
 */
export class FrameMeter {
  private readonly times: Float32Array;
  private next = 0;
  private filled = 0;

  /** @param size how many recent frames to remember */
  constructor(size = 120) {
    this.times = new Float32Array(size);
  }

  /** Records one frame. `ms` is the time since the frame before it. */
  add(ms: number): void {
    this.times[this.next] = ms;
    this.next = (this.next + 1) % this.times.length;
    this.filled = Math.min(this.filled + 1, this.times.length);
  }

  get count(): number {
    return this.filled;
  }

  /** Mean frame time in milliseconds, or 0 before any frame. */
  get average(): number {
    if (this.filled === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.filled; i++) sum += this.times[i];
    return sum / this.filled;
  }

  /** Longest remembered frame time in milliseconds. */
  get worst(): number {
    let worst = 0;
    for (let i = 0; i < this.filled; i++) worst = Math.max(worst, this.times[i]);
    return worst;
  }

  /** Frames per second over the remembered frames. */
  get fps(): number {
    const average = this.average;
    return average > 0 ? 1000 / average : 0;
  }

  reset(): void {
    this.next = 0;
    this.filled = 0;
  }
}
