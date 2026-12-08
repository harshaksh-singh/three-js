import RAPIER from '@dimforge/rapier3d-compat';

let loading: Promise<void> | null = null;

/** The engine is WebAssembly and has to finish loading before a `Simulation` is created. */
export function loadPhysics(): Promise<void> {
  loading ??= RAPIER.init();
  return loading;
}

export { RAPIER };
