import type { Ball } from './ball';
import { CELL_VOID } from './layout';
import type { Membrane, SurfaceSample } from './membrane';

/**
 * How a ball and the membrane push on each other.
 *
 * The surface acts like a stiff, slightly lossy spring: the deeper a ball
 * sinks in and the faster the two close on each other, the harder the push.
 * The numbers are a compromise. Stiffer keeps balls from visibly sinking;
 * softer keeps the exchange stable at 120 steps per second, because the patch
 * of membrane under a ball weighs only a few kilograms.
 */
export const CONTACT = {
  /** Spring rate in N/m. A 60 kg ball rests about 2 cm deep. */
  stiffness: 30_000,
  /** Loss in N per m/s of closing speed. */
  damping: 450,
  /** Mass in kg up to which the figures above apply as they are. Heavier balls scale them up. */
  referenceMass: 60,
  /** Rolling resistance: fraction of sideways speed lost per second while touching. */
  rollDrag: 0.35,
  /** Smallest footprint a ball presses on, in metres. Keeps at least a few nodes under it. */
  minFootprint: 0.7,
};

/**
 * Works out the contact between one ball and the membrane for the coming
 * step. The ball gets the push along the surface normal, so a slope shoves it
 * sideways and a rising surface throws it. The membrane gets the same push
 * back, which is what makes dents under weight and waves from landings.
 *
 * Nothing here pulls: if the surface drops away faster than the ball falls,
 * the push is zero and the ball is in the air.
 */
export function pressOnMembrane(ball: Ball, membrane: Membrane, scratch: SurfaceSample): void {
  ball.support = 0;
  ball.depth = 0;

  const surface = membrane.sample(ball.x, ball.z, scratch);
  if (surface.cell !== CELL_VOID) {
    // Unit normal of the surface under the ball.
    const scale = 1 / Math.hypot(surface.slopeX, 1, surface.slopeZ);
    const nx = -surface.slopeX * scale;
    const ny = scale;
    const nz = -surface.slopeZ * scale;

    const depth = ball.radius - (ball.y - surface.height) * ny;
    // A ball whose whole body is below the surface is under the arena, not on it.
    if (depth > 0 && depth < ball.radius * 2) {
      // Speed at which the surface and the ball approach each other along the normal.
      const closing = (surface.velocity - ball.vy) * ny - ball.vx * nx - ball.vz * nz;
      // Heavier balls get a proportionally stiffer contact, or a boss would
      // sink deep into the surface and barely feel a wave passing under it.
      const heft = Math.max(1, ball.mass / CONTACT.referenceMass);
      const push = heft * (CONTACT.stiffness * depth + CONTACT.damping * closing);

      if (push > 0) {
        ball.fx += push * nx;
        ball.fy += push * ny;
        ball.fz += push * nz;
        membrane.applyForce(
          ball.x,
          ball.z,
          -push * ny,
          Math.max(ball.radius, CONTACT.minFootprint),
        );

        const drag = CONTACT.rollDrag * ball.mass;
        ball.fx -= drag * ball.vx;
        ball.fz -= drag * ball.vz;

        ball.support = push;
        ball.depth = depth;
      }
    }
  }

  ball.grounded = ball.support > 0;
  ball.airSteps = ball.grounded ? 0 : ball.airSteps + 1;
}
