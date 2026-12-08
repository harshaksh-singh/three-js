/** Simulation rate. Everything in `sim/` advances in steps of exactly this size. */
export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

/**
 * Membrane tension in N/m. It is the same everywhere; materials differ only in
 * how heavy they are, which is what changes their wave speed.
 */
export const TENSION = 648;

/** Downward acceleration of everything that is not held up, in m/s^2. */
export const GRAVITY = 9.81;
