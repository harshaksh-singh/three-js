// Everything in sim/ advances in steps of exactly this size.
export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

// N/m, the same everywhere. Materials differ only in density, which sets their wave speed.
export const TENSION = 648;

// m/s^2
export const GRAVITY = 9.81;
