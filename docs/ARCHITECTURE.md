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
| `sim/`    | Game state and how it changes                        | the Rapier physics engine    |
| `core/`   | Timing that is independent of both sim and rendering | nothing                      |
| `render/` | Turning sim state into pictures                      | `sim/` (read only), Three.js |
| `input/`  | Turning mouse and keyboard into sim-space intentions | `sim/` (read only), Three.js |
| `main.ts` | Creating the pieces and running the loop             | everything                   |

`sim/` has no Three.js and no DOM in it; its only outside dependency is the Rapier physics
engine. That is what lets the unit tests run the real simulation in plain Node, with no
browser and no mocks.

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

## Bodies and the physics engine

Things that stand on the floor are handled by a hybrid of this project's code and Rapier.

| Part                                    | Handled by                      |
| --------------------------------------- | ------------------------------- |
| The membrane                            | the solver in `sim/membrane.ts` |
| Contact between a ball and the membrane | `sim/contact.ts`                |
| Gravity, ball against ball              | Rapier                          |

Rapier's world has no floor in it. It offers a heightfield collider, and using that for the
floor was considered and rejected:

- Its heights cannot be edited in place, so it would have to be rebuilt every step.
- A static collider has no surface velocity. A floor that rises under an enemy would lift it
  but never _throw_ it, and throwing things is the game.

### Contact

Each step, every ball samples the membrane directly under it: height, vertical speed and
slope. If the ball overlaps the surface, the surface pushes it along its normal like a stiff,
slightly lossy spring:

```
push = stiffness · depth + damping · closing speed        (never negative)
```

- The ball gets `push` along the surface normal. On a slope that has a sideways part, which
  is what rolls balls into dents. On a rising surface it is large, which is what throws them.
- The membrane gets the vertical part of the same push back, spread over the ball's footprint
  with `applyForce`. That is what makes a dent under weight and a wave from a landing.
- The push is never negative. If the surface drops away faster than the ball falls, there is
  no contact and the ball is simply in the air.

The stiffness is a compromise. The patch of membrane under a ball weighs only a few
kilograms, so a very stiff contact would be unstable at 120 steps per second; the chosen
value lets a 60 kg ball rest about 2 cm deep.

### Step order

```
1. Director: may start a round, drop in an enemy, or call the game won.
2. Player and enemies decide what forces they want (steering, jump push, stomp kick, ram).
3. Contact: each ball and the membrane exchange their push.
4. Enemies read the push they just received and may break.
5. Membrane steps.
6. Balls hand their collected forces to Rapier; Rapier steps.
7. Positions and velocities are read back; fallen and broken things are removed, and a
   fallen player costs a life.
```

Forces are always computed from the state at the start of the step and then applied to both
sides, so each side receives exactly what the other gave.

### Player moves are physics, not effects

| Move   | What the code does                                            | Where the wave comes from           |
| ------ | ------------------------------------------------------------- | ----------------------------------- |
| Roll   | Force towards a wanted velocity                               | The moving weight                   |
| Jump   | Pushes the ball up and the floor down, equally, over 12 steps | The push-off, then the landing      |
| Stomp  | Kicks the ball downwards. Nothing is applied to the floor     | Contact, as the ball drives into it |
| Dive   | Sets a downward speed in mid-air                              | Contact on landing                  |
| Anchor | Doubles the ball's mass while it is on the floor              | The heavier load                    |

A stomp and a landing therefore share one code path, and nothing the player does writes a
wave into the membrane directly.

### Enemies

`Enemy` holds what every enemy shares; `Roller` and `Hopper` are small classes on top of it.

| State   | What it does                                                        |
| ------- | ------------------------------------------------------------------- |
| chase   | Pushes towards the player, weakly, and only while on the floor      |
| windup  | Brakes and waits. This is the player's warning                      |
| dash    | One kick straight at the player's position, then no steering at all |
| recover | Coasts as a loose ball                                              |

A ram's damage is the collision itself, resolved by Rapier from the two masses and speeds.
The only thing the game adds is that the player loses grip for a moment, so the knock carries
somewhere. An anchored player keeps its grip.

The Hopper adds one sense and one move. Each step it samples the membrane's vertical speed at
six points two metres around itself; if any is fast, it pushes off (up for the Hopper, down
by the same impulse for the floor). After landing it cannot hop again for 1.4 seconds.

### How enemies break

Every ball knows how hard the floor is pushing on it. An enemy divides that by its own weight
to get a load in g, smooths it over a few steps and breaks above a limit (2.6 g). Measured
loads on a Roller from a full stomp, by distance from the player:

| Distance | 2 m | 3 m | 4 m | 6 m | 8 m | 11 m |
| -------- | --- | --- | --- | --- | --- | ---- |
| Load (g) | 4.5 | 3.5 | 2.9 | 2.2 | 2.0 | 1.7  |

So one full stomp reaches about four metres, and nothing in the code says so; the number
falls out of the wave. Readings near the limit vary by a few tenths with timing and position,
which is why the limit sits a little under the four-metre figure.

A Hopper in the air has no contact and so no load: the wave passes under it. Its own landing
is cushioned for a quarter of a second, or its hop would break it. Being thrown by a wave and
landing hard is not cushioned.

What waves do _not_ do well is carry things sideways. A ball rides up and over a passing wave
and ends up almost where it started; even a full stomp at two metres shoves a Roller only
about a metre. Ring-outs come from ramming and from enemies caught near the rim, not from
waves sweeping the arena.

### Why the arena is the size it is

Two measurements set the Drum's shape.

- **A ram carries the player about six metres.** The collision launches the ball at roughly
  7 m/s, but it is dragging its own dent along at close to the wave speed, which slows it
  quickly. On the first, 18 m arena that made rams harmless: scripted players took over fifty
  hits without ever reaching the edge. At 13 m one hit from mid-floor is a real threat.
- **A clamped rim is a kerb.** A ball sits in a dent, so to cross a clamped edge it has to
  climb out of it, and a weakly knocked ball is turned back. Where the rim has a gap the
  membrane droops to an open edge and nothing stops it. The Drum therefore has four gaps:
  the clamped stretches reflect waves and forgive mistakes, the gaps are where lives are lost.

### Rounds and lives

`Director` runs the game's arc and never touches physics. It reads a list of rounds
(`sim/rounds.ts`), each a schedule of arrivals, and moves through
`ready → intro → fight → cleared → …→ won`, or to `lost` when the lives run out.

- A round is cleared when every scheduled enemy has arrived and none is left.
- At most ten enemies are alive at once; later arrivals wait.
- Enemies drop in on a ring, never within six metres of the player.
- A fall costs a life only while a game is running. The player returns to the centre and
  cannot be staggered for two seconds.

## Testing

| Level      | Tool                         | What it covers                                                                                       |
| ---------- | ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| Unit       | Vitest                       | The solver against known physics; contact; every player move; Roller behaviour and breaking          |
| End to end | Playwright                   | The built game boots in Chromium, takes keyboard input, breaks a Roller with a stomp, logs no errors |
| Static     | TypeScript, ESLint, Prettier | Types, lint rules, formatting                                                                        |

All of them run in CI on every push (`.github/workflows/ci.yml`).
