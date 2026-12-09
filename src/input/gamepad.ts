import type { PlayerInput } from '../sim/player';

/** The part of a browser `Gamepad` that is read here. */
export interface PadState {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

export type MenuPress = 'pause' | 'confirm';

export const DEAD_ZONE = 0.2;

// Button numbers from the standard gamepad layout.
const JUMP = [0];
const STOMP = [2, 7];
const ANCHOR = [1, 4, 6];
const UP = [12];
const DOWN = [13];
const LEFT = [14];
const RIGHT = [15];
const CONFIRM = [3];
const PAUSE = [9];

/** A stick reading with the slack around its centre removed. Never longer than 1. */
export function stick(x: number, y: number, deadZone: number): { x: number; y: number } {
  const length = Math.hypot(x, y);
  if (length <= deadZone) return { x: 0, y: 0 };
  // Measured from the edge of the dead zone, so movement starts from nothing rather than a lurch.
  const scale = Math.min(1, (length - deadZone) / (1 - deadZone)) / length;
  return { x: x * scale, y: y * scale };
}

/**
 * Adds the pad to whatever `out` already holds, so it works alongside the keyboard.
 * @param heading unit vector along the ground in the direction the camera looks
 */
export function readPad(pad: PadState, heading: { x: number; z: number }, out: PlayerInput): void {
  const tilt = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0, DEAD_ZONE);
  // A stick pushed away from the player reads negative.
  const ahead = axis(pad, UP, DOWN) - tilt.y;
  const side = axis(pad, RIGHT, LEFT) + tilt.x;

  out.moveX += heading.x * ahead - heading.z * side;
  out.moveZ += heading.z * ahead + heading.x * side;

  out.jump ||= any(pad, JUMP);
  out.stomp ||= any(pad, STOMP);
  out.anchor ||= any(pad, ANCHOR);
}

/** The first usable pad in what `navigator.getGamepads()` returns, which has gaps in it. */
export function pickPad<T extends { connected: boolean; mapping: string }>(
  pads: readonly (T | null | undefined)[],
): T | null {
  // Only the standard layout puts the buttons where this file expects them.
  return pads.find((pad) => pad?.connected && pad.mapping === 'standard') ?? null;
}

/** Turns the held menu buttons into single presses. */
export class MenuButtons {
  private pauseHeld = false;
  private confirmHeld = false;

  /** Call once a frame. Returns a button on the frame it goes down and not again until released. */
  update(pad: PadState | null): MenuPress | null {
    const pause = pad !== null && any(pad, PAUSE);
    const confirm = pad !== null && any(pad, CONFIRM);

    let press: MenuPress | null = null;
    if (confirm && !this.confirmHeld) press = 'confirm';
    if (pause && !this.pauseHeld) press = 'pause';

    this.pauseHeld = pause;
    this.confirmHeld = confirm;
    return press;
  }
}

function axis(pad: PadState, positive: number[], negative: number[]): number {
  return (any(pad, positive) ? 1 : 0) - (any(pad, negative) ? 1 : 0);
}

function any(pad: PadState, indices: number[]): boolean {
  return indices.some((index) => {
    const button = pad.buttons[index];
    // Some pads report a trigger by how far it is pulled and never set `pressed`.
    return button !== undefined && (button.pressed || button.value > 0.5);
  });
}
