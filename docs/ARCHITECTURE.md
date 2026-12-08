# Architecture

## The one rule

**Anything that moves a body must come from the simulation. Rendering may only decorate.**

The whole game depends on the floor behaving like a real wave medium. If a shader could add a
ripple that the solver does not know about, the player would see waves that cannot push
anything, and the game would be lying to them. So the code is split along that line.

## Layers

```
            ┌────────────────────────────────────────────────────┐
  input ──▶ │  sim/        membrane, materials, layouts, rules    │ ──▶ numbers
            │              pure TypeScript, fixed 120 Hz step     │
            └───────────────────────┬────────────────────────────┘
                                    │ read-only
            ┌───────────────────────▼────────────────────────────┐
            │  render/     mesh, shaders, backdrop, inspector     │ ──▶ pixels
            │              once per displayed frame               │
            └────────────────────────────────────────────────────┘
```

| Folder    | Responsibility                                       | May import                   |
| --------- | ---------------------------------------------------- | ---------------------------- |
| `sim/`    | Game state and how it changes                        | nothing outside `sim/`       |
| `core/`   | Timing that is independent of both sim and rendering | nothing                      |
| `render/` | Turning sim state into pictures                      | `sim/` (read only), Three.js |
| `input/`  | Turning mouse and keyboard into sim-space intentions | `sim/` (read only), Three.js |
| `main.ts` | Creating the pieces and running the loop             | everything                   |

`sim/` has no Three.js and no DOM in it. That is what lets the unit tests run the real solver
in plain Node, with no browser and no mocks.

## The frame

```
requestAnimationFrame
  ├─ FixedStepper: how many 1/120 s steps fit in the time since last frame?
  ├─ for each step:  Simulation.step()
  ├─ MembraneView.sync(): copy heights and velocities into a texture
  ├─ FieldInspector.update(): repaint the debug panel if it is open
  └─ Stage.render(): draw, bloom, tone-map
```

The simulation always advances in steps of exactly 1/120 s. A slow frame runs more steps, a
fast frame may run none. If the page stalls badly, at most eight steps are run and the rest of
the backlog is dropped, so a hitch slows the game briefly but can never snowball.

## Key decisions

### The solver runs on the CPU

A wave solver is a natural fit for the GPU, and at this grid size the GPU would be faster. It
runs on the CPU anyway, in typed arrays, because:

- Bodies and enemy logic need the height, slope and speed of the floor at arbitrary points,
  every step. Reading results back from the GPU every step is slow and awkward.
- The CPU version gives identical results on every run, which makes tests and replays
  possible.
- It is cheap. The Drum has about 9,000 moving nodes; one step takes roughly 0.2 ms.

### The mesh matches the grid one to one

The floor mesh has exactly one vertex per solver node. Each frame the solver's `height` and
`velocity` arrays are copied into a two-channel float texture, and the vertex shader reads its
own node with `texelFetch`. There is no resampling step where the picture could diverge from
the physics.

The fragment shader colours the surface from the same two numbers plus the slope. Bright
means fast or steep; nothing glows unless it is really moving.

### Region outlines are stored as distances

Whether a point is membrane, gel or pinned is a per-node yes or no. Sampling that directly
gives staircase edges. `MembraneView` converts each region into a small signed-distance field
(how many cells to the nearest edge), blurs it lightly and lets the GPU interpolate. The
result is a smooth outline that still follows the solver's grid.

### Fixed timestep, checked speed limit

The solver is only stable while waves move less than about 0.7 cells per step. With a fixed
step that is a constant, so it is checked once when a membrane is built. See
[WAVE_SOLVER.md](WAVE_SOLVER.md).

### A debug handle on the running game

`window.taut` exposes a few functions (`tick`, `energy`, `stomp`, `sample`). The browser tests
use it to drive the simulation and read results without depending on pixel positions. It is
also handy in the console.

## Planned: bodies and the physics engine

The next milestone adds things that stand on the floor. The plan is a hybrid:

| Part                                      | Handled by            |
| ----------------------------------------- | --------------------- |
| The membrane                              | this project's solver |
| Contact between a body and the membrane   | custom code           |
| Body against body, props, walls, triggers | Rapier                |

Rapier offers a heightfield collider, and using it for the floor was considered and rejected:

- Its heights cannot be edited in place, so it would have to be rebuilt every step.
- A static collider has no surface velocity. A floor that rises under an enemy would lift it
  but never _throw_ it, and throwing things is the game.

Instead each body will sample the floor under it, receive a spring-and-damper contact force
from the surface height and speed, and push back on the membrane with the opposite force
through `applyForce` / `applyImpulse`. Rapier then resolves everything bodies do to each
other. The planned step order:

1. Read input, queue stomps.
2. For each body: sample the floor, compute contact and friction forces, apply to the body.
3. Apply the opposite forces to the membrane.
4. Step the membrane.
5. Step Rapier.
6. Run game rules.

Rapier is not a dependency yet. It will be added when there is something for it to do.

## Testing

| Level      | Tool                         | What it covers                                                                                      |
| ---------- | ---------------------------- | --------------------------------------------------------------------------------------------------- |
| Unit       | Vitest                       | The solver against known physics; layouts; the fixed-step loop                                      |
| End to end | Playwright                   | The built game boots in Chromium, simulates, reacts to a stomp, shows the inspector, logs no errors |
| Static     | TypeScript, ESLint, Prettier | Types, lint rules, formatting                                                                       |

All of them run in CI on every push (`.github/workflows/ci.yml`).
