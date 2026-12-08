import type { PlayerInput } from '../sim/player';

const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];

/** Tracks which keys are down and turns them into what the player is asking for. */
export class Controls {
  private readonly held = new Set<string>();

  constructor() {
    window.addEventListener('keydown', (event) => {
      this.held.add(event.code);
      // Stop the arrow keys and space from scrolling the page.
      if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
    });
    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    // A key released while the window is elsewhere would otherwise stay "down" forever.
    window.addEventListener('blur', () => this.held.clear());
  }

  /**
   * Fills in the player's input for the next step.
   *
   * @param heading unit vector along the ground in the direction the camera
   *   looks, so that "forward" always means away from the viewer
   */
  read(heading: { x: number; z: number }, out: PlayerInput): void {
    const ahead = this.axis(FORWARD, BACK);
    const side = this.axis(RIGHT, LEFT);

    // The camera's right-hand direction is its heading turned a quarter circle.
    out.moveX = heading.x * ahead - heading.z * side;
    out.moveZ = heading.z * ahead + heading.x * side;
  }

  private axis(positive: string[], negative: string[]): number {
    return (this.any(positive) ? 1 : 0) - (this.any(negative) ? 1 : 0);
  }

  private any(codes: string[]): boolean {
    return codes.some((code) => this.held.has(code));
  }
}
