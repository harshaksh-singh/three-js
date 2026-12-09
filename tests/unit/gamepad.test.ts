import { describe, expect, it } from 'vitest';
import {
  DEAD_ZONE,
  MenuButtons,
  pickPad,
  readPad,
  stick,
  type PadState,
} from '../../src/input/gamepad';
import { noInput, type PlayerInput } from '../../src/sim/player';

const NORTH = { x: 0, z: -1 };
const EAST = { x: 1, z: 0 };

/** A pad at rest, apart from the given stick position and held buttons. */
function pad(axes: number[] = [0, 0], held: number[] = []): PadState {
  const buttons = Array.from({ length: 17 }, (_, index) => {
    const pressed = held.includes(index);
    return { pressed, value: pressed ? 1 : 0 };
  });
  return { axes: [...axes, 0, 0], buttons };
}

function read(state: PadState, heading = NORTH, out = noInput()): PlayerInput {
  readPad(state, heading, out);
  return out;
}

describe('the stick dead zone', () => {
  it('gives exactly nothing inside it', () => {
    expect(stick(0, 0, 0.2)).toEqual({ x: 0, y: 0 });
    expect(stick(0.1, -0.1, 0.2)).toEqual({ x: 0, y: 0 });
    expect(stick(0.2, 0, 0.2)).toEqual({ x: 0, y: 0 });
  });

  it('starts from nothing at its edge', () => {
    const just = stick(0.2 + 1e-6, 0, 0.2);
    expect(just.x).toBeGreaterThan(0);
    expect(just.x).toBeLessThan(1e-5);
    expect(just.y).toBe(0);
  });

  it('rises evenly from the edge to full tilt', () => {
    expect(stick(0.6, 0, 0.2).x).toBeCloseTo(0.5, 10);
    expect(stick(0, -0.4, 0.2).y).toBeCloseTo(-0.25, 10);
  });

  it('reaches 1 at full tilt', () => {
    expect(stick(1, 0, 0.2)).toEqual({ x: 1, y: 0 });
    expect(stick(0, -1, 0.2)).toEqual({ x: 0, y: -1 });
  });

  it('keeps the direction of the stick', () => {
    const tilt = stick(0.3, -0.4, 0.2);
    expect(tilt.y / tilt.x).toBeCloseTo(-0.4 / 0.3, 10);
    expect(Math.hypot(tilt.x, tilt.y)).toBeCloseTo(0.3 / 0.8, 10);
  });

  it('clamps a diagonal at full tilt to length 1', () => {
    const tilt = stick(1, 1, 0.2);
    expect(Math.hypot(tilt.x, tilt.y)).toBeCloseTo(1, 10);
    expect(tilt.x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(tilt.y).toBeCloseTo(Math.SQRT1_2, 10);
  });
});

describe('moving with the pad', () => {
  // What the keyboard gives: W is the heading itself, D is the heading turned a quarter circle.
  it.each([
    { heading: NORTH, ahead: { x: 0, z: -1 }, right: { x: 1, z: 0 } },
    { heading: EAST, ahead: { x: 1, z: 0 }, right: { x: 0, z: 1 } },
  ])('follows the heading ($heading.x, $heading.z)', ({ heading, ahead, right }) => {
    const up = read(pad([0, -1]), heading);
    expect(up.moveX).toBeCloseTo(ahead.x, 10);
    expect(up.moveZ).toBeCloseTo(ahead.z, 10);

    const down = read(pad([0, 1]), heading);
    expect(down.moveX).toBeCloseTo(-ahead.x, 10);
    expect(down.moveZ).toBeCloseTo(-ahead.z, 10);

    const toRight = read(pad([1, 0]), heading);
    expect(toRight.moveX).toBeCloseTo(right.x, 10);
    expect(toRight.moveZ).toBeCloseTo(right.z, 10);

    const toLeft = read(pad([-1, 0]), heading);
    expect(toLeft.moveX).toBeCloseTo(-right.x, 10);
    expect(toLeft.moveZ).toBeCloseTo(-right.z, 10);
  });

  it('is analogue', () => {
    const half = read(pad([0, -(DEAD_ZONE + (1 - DEAD_ZONE) / 2)]));
    expect(half.moveX).toBeCloseTo(0, 10);
    expect(half.moveZ).toBeCloseTo(-0.5, 10);
  });

  it('ignores a stick resting slightly off centre', () => {
    const out = read(pad([0.08, -0.05]));
    expect(out.moveX).toBe(0);
    expect(out.moveZ).toBe(0);
  });

  it.each([
    { name: 'up', button: 12, x: 0, z: -1 },
    { name: 'down', button: 13, x: 0, z: 1 },
    { name: 'left', button: 14, x: -1, z: 0 },
    { name: 'right', button: 15, x: 1, z: 0 },
  ])('moves $name with the d-pad', ({ button, x, z }) => {
    const out = read(pad([0, 0], [button]));
    expect(out.moveX).toBeCloseTo(x, 10);
    expect(out.moveZ).toBeCloseTo(z, 10);
  });

  it('turns the d-pad with the heading too', () => {
    const out = read(pad([0, 0], [12]), EAST);
    expect(out.moveX).toBeCloseTo(1, 10);
    expect(out.moveZ).toBeCloseTo(0, 10);
  });

  it('cancels opposite d-pad directions', () => {
    const out = read(pad([0, 0], [12, 13, 14, 15]));
    expect(out.moveX).toBeCloseTo(0, 10);
    expect(out.moveZ).toBeCloseTo(0, 10);
  });
});

describe('the pad buttons', () => {
  it('does nothing at rest', () => {
    expect(read(pad())).toEqual(noInput());
  });

  it.each([
    { name: 'A', button: 0, action: 'jump' },
    { name: 'X', button: 2, action: 'stomp' },
    { name: 'the right trigger', button: 7, action: 'stomp' },
    { name: 'B', button: 1, action: 'anchor' },
    { name: 'the left bumper', button: 4, action: 'anchor' },
    { name: 'the left trigger', button: 6, action: 'anchor' },
  ] as const)('maps $name to $action', ({ button, action }) => {
    expect(read(pad([0, 0], [button]))).toEqual({ ...noInput(), [action]: true });
  });

  it.each([3, 5, 8, 9, 10, 11, 16])('leaves button %i to something else', (button) => {
    expect(read(pad([0, 0], [button]))).toEqual(noInput());
  });

  it('counts a trigger pulled more than half way', () => {
    const state = pad();
    const buttons = [...state.buttons];
    buttons[7] = { pressed: false, value: 0.8 };
    expect(read({ axes: state.axes, buttons }).stomp).toBe(true);

    buttons[7] = { pressed: false, value: 0.5 };
    expect(read({ axes: state.axes, buttons }).stomp).toBe(false);
  });

  it('counts a button that is pressed whatever its value says', () => {
    const state = pad();
    const buttons = [...state.buttons];
    buttons[6] = { pressed: true, value: 0 };
    expect(read({ axes: state.axes, buttons }).anchor).toBe(true);
  });
});

describe('the pad alongside the keyboard', () => {
  it('adds its movement to what is already there', () => {
    const out = { ...noInput(), moveX: 1, moveZ: 0 };
    read(pad([0, -1]), NORTH, out);
    expect(out.moveX).toBeCloseTo(1, 10);
    expect(out.moveZ).toBeCloseTo(-1, 10);
  });

  it('keeps buttons the keyboard is holding', () => {
    const out = { ...noInput(), moveX: 0.5, jump: true, stomp: true, anchor: true };
    read(pad(), NORTH, out);
    expect(out).toEqual({ moveX: 0.5, moveZ: 0, jump: true, stomp: true, anchor: true });
  });

  it('adds its own buttons to the keyboard ones', () => {
    const out = { ...noInput(), jump: true };
    read(pad([0, 0], [2]), NORTH, out);
    expect(out).toEqual({ ...noInput(), jump: true, stomp: true });
  });
});

describe('a pad with parts missing', () => {
  it('reads as neutral with no axes and no buttons', () => {
    expect(read({ axes: [], buttons: [] })).toEqual(noInput());
  });

  it('reads as neutral with one axis', () => {
    const out = read({ axes: [0], buttons: [] });
    expect(out.moveX).toBe(0);
    expect(out.moveZ).toBe(0);
  });

  it('still reads the buttons it has', () => {
    const out = read({ axes: [], buttons: [{ pressed: true, value: 1 }] });
    expect(out).toEqual({ ...noInput(), jump: true });
  });

  it('gives no menu press', () => {
    expect(new MenuButtons().update({ axes: [], buttons: [] })).toBeNull();
  });
});

describe('choosing a pad', () => {
  const standard = { connected: true, mapping: 'standard', id: 'standard' };
  const odd = { connected: true, mapping: '', id: 'odd' };
  const unplugged = { connected: false, mapping: 'standard', id: 'unplugged' };

  it('gives null when there is nothing', () => {
    expect(pickPad([])).toBeNull();
    expect(pickPad([null, null, null, null])).toBeNull();
  });

  it('skips the empty slots', () => {
    expect(pickPad([null, standard, null])).toBe(standard);
  });

  it('skips a pad that has been unplugged', () => {
    expect(pickPad([unplugged, standard])).toBe(standard);
    expect(pickPad([unplugged])).toBeNull();
  });

  it('skips a pad with an unknown layout', () => {
    expect(pickPad([odd, standard])).toBe(standard);
    expect(pickPad([odd])).toBeNull();
  });

  it('takes the first of several', () => {
    const second = { ...standard, id: 'second' };
    expect(pickPad([null, standard, second])).toBe(standard);
  });
});

describe('the menu buttons', () => {
  const START = 9;
  const Y = 3;

  it('reports Start as pause and Y as confirm', () => {
    expect(new MenuButtons().update(pad([0, 0], [START]))).toBe('pause');
    expect(new MenuButtons().update(pad([0, 0], [Y]))).toBe('confirm');
  });

  it('reports nothing at rest or for other buttons', () => {
    const menu = new MenuButtons();
    expect(menu.update(pad())).toBeNull();
    expect(menu.update(pad([0, -1], [0, 1, 2, 4, 6, 7, 12]))).toBeNull();
  });

  it('reports a held button once', () => {
    const menu = new MenuButtons();
    expect(menu.update(pad([0, 0], [START]))).toBe('pause');
    expect(menu.update(pad([0, 0], [START]))).toBeNull();
    expect(menu.update(pad([0, 0], [START]))).toBeNull();
  });

  it('reports it again after it is released', () => {
    const menu = new MenuButtons();
    expect(menu.update(pad([0, 0], [Y]))).toBe('confirm');
    expect(menu.update(pad())).toBeNull();
    expect(menu.update(pad([0, 0], [Y]))).toBe('confirm');
  });

  it('tracks the two buttons separately', () => {
    const menu = new MenuButtons();
    expect(menu.update(pad([0, 0], [START]))).toBe('pause');
    expect(menu.update(pad([0, 0], [START, Y]))).toBe('confirm');
    expect(menu.update(pad([0, 0], [START, Y]))).toBeNull();
  });

  it('treats an unplugged pad as a release', () => {
    const menu = new MenuButtons();
    expect(menu.update(pad([0, 0], [START]))).toBe('pause');
    expect(menu.update(null)).toBeNull();
    expect(menu.update(pad([0, 0], [START]))).toBe('pause');
  });
});
