import type { PlayerInput } from '../sim/player';
import { MenuButtons, pickPad, readPad, type MenuPress } from './gamepad';

const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const JUMP = ['Space'];
const STOMP = ['KeyF', 'KeyJ'];
const ANCHOR = ['ShiftLeft', 'ShiftRight'];

function gamepads(): (Gamepad | null)[] {
  try {
    return navigator.getGamepads?.() ?? [];
  } catch {
    // A page embedded in a frame without gamepad permission is refused outright.
    return [];
  }
}

export class Controls {
  private readonly held = new Set<string>();
  /** Pressed since the last read, so a tap shorter than a frame still counts. */
  private readonly tapped = new Set<string>();
  private mouseStomp = false;
  private readonly menuButtons = new MenuButtons();
  private menuPress: MenuPress | null = null;

  constructor(surface: HTMLElement) {
    surface.addEventListener('pointerdown', (event) => {
      if (event.button === 0) this.mouseStomp = true;
    });
    window.addEventListener('pointerup', (event) => {
      if (event.button === 0) this.mouseStomp = false;
    });

    window.addEventListener('keydown', (event) => {
      this.held.add(event.code);
      this.tapped.add(event.code);
      // Stop the arrow keys and space from scrolling the page.
      if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
    });
    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    // A key released while the window is elsewhere would otherwise stay "down" forever.
    window.addEventListener('blur', () => {
      this.held.clear();
      this.tapped.clear();
      this.mouseStomp = false;
    });
  }

  /** @param heading unit vector along the ground in the direction the camera looks */
  read(heading: { x: number; z: number }, out: PlayerInput): void {
    const ahead = this.axis(FORWARD, BACK);
    const side = this.axis(RIGHT, LEFT);

    // The camera's right-hand direction is its heading turned a quarter circle.
    out.moveX = heading.x * ahead - heading.z * side;
    out.moveZ = heading.z * ahead + heading.x * side;

    out.jump = this.any(JUMP);
    out.stomp = this.mouseStomp || this.any(STOMP);
    out.anchor = this.any(ANCHOR);
    this.tapped.clear();

    const pad = pickPad(gamepads());
    if (pad) readPad(pad, heading, out);
    this.menuPress = this.menuButtons.update(pad) ?? this.menuPress;
  }

  /** A Start or Y press on the gamepad, handed out once. */
  takeMenuPress(): MenuPress | null {
    const press = this.menuPress;
    this.menuPress = null;
    return press;
  }

  private axis(positive: string[], negative: string[]): number {
    return (this.any(positive) ? 1 : 0) - (this.any(negative) ? 1 : 0);
  }

  private any(codes: string[]): boolean {
    return codes.some((code) => this.held.has(code) || this.tapped.has(code));
  }
}
