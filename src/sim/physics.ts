import RAPIER from '@dimforge/rapier3d-compat';

let loading: Promise<void> | null = null;

/**
 * Loads the rigid-body engine. It ships as WebAssembly, so it has to finish
 * loading before the first `Simulation` is created.
 */
export function loadPhysics(): Promise<void> {
  loading ??= RAPIER.init();
  return loading;
}

export { RAPIER };
