import { beforeAll } from 'vitest';
import { loadPhysics } from '../../src/sim/physics';

// The physics engine is WebAssembly and has to be loaded once before any test builds a world.
beforeAll(loadPhysics);
