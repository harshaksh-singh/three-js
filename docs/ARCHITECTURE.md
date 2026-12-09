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

| Folder    | Responsibility                                                | May import                   |
| --------- | ------------------------------------------------------------- | ---------------------------- |
| `sim/`    | Game state and how it changes                                 | the Rapier physics engine    |
| `core/`   | Timing that is independent of both sim and rendering          | nothing                      |
| `render/` | Turning sim state into pictures                               | `sim/` (read only), Three.js |
| `input/`  | Turning mouse, keyboard and gamepad into sim-space intentions | `sim/` (read only), Three.js |
| `main.ts` | Creating the pieces and running the loop                      | everything                   |

`sim/` has no Three.js and no DOM in it; its only outside dependency is the Rapier physics
engine. That is what lets the unit tests run the real simulation in plain Node, with no
browser and no mocks.

## The frame

```
requestAnimationFrame
  ├─ FrameMeter / QualityGovernor: is the machine keeping up? adjust resolution if not
  ├─ FixedStepper: how many 1/120 s steps fit in the time since last frame?
  ├─ for each step:  Simulation.step()
  ├─ play a sound for each event the steps reported
  ├─ draw everything part-way between its last two steps (see below)
  ├─ MembraneView.sync(): copy blended heights into a texture
  ├─ Hud.update(): touch the page only where something changed
  └─ Stage.render(): draw, bloom, tone-map
```

The simulation always advances in steps of exactly 1/120 s. A slow frame runs more steps, a
fast frame may run none. If the page stalls badly, at most eight steps are run and the rest of
the backlog is dropped, so a hitch slows the game briefly but can never snowball.

### Smooth motion

Three separate things can make a game stutter, and each has its own answer here.

- **Steps and frames do not line up.** At 120 steps a second, a 144 Hz display gets one step
  on most frames and none on some; a 60 Hz display with uneven frame times gets one, two or
  three. Drawn straight from the latest step, that is visible as judder even at a perfect
  frame rate. So every ball and the membrane keep their state from one step earlier, and the
  renderer draws each of them blended between the two by how far the present moment is
  through the current step (`FixedStepper.alpha`). The cost is one step, 8 ms, of delay.
  This is also why the game does not lock itself to 60 fps: it does not need to.
- **The graphics card cannot keep up.** `QualityGovernor` watches frame times a window at a
  time. If the average drops below about 57 fps it lowers the render resolution one level;
  after a good stretch it tries the level above again, and if that fails it waits twice as
  long before the next try. A single long frame, or a hidden tab, changes nothing.
- **Something new appears.** The first time a kind of object is drawn, its shader has to be
  built, which can freeze the picture for tens of milliseconds. Every kind of enemy is built
  once behind the start screen so that does not happen mid-fight.

Smaller savings: the HUD only writes to the page when a value has changed, the inspector
does no work while closed, and audio parameters are only rescheduled when they have moved.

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

`window.slamwave` exposes a few functions (`tick`, `energy`, `stomp`, `sample`). The browser tests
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

`Enemy` holds what every enemy shares, and `Hopper` adds the jump. The seven kinds are those
two classes with different numbers, listed in `sim/kinds.ts`.

| State   | What it does                                                        |
| ------- | ------------------------------------------------------------------- |
| chase   | Pushes towards the player, weakly, and only while on the floor      |
| windup  | Brakes and waits. This is the player's warning                      |
| dash    | One kick straight at the player's position, then no steering at all |
| recover | Coasts as a loose ball                                              |

A ram's damage is the collision itself, resolved by Rapier from the two masses and speeds.
The only thing the game adds is that the player loses grip for a moment, so the knock carries
somewhere. An anchored player keeps its grip.

A parry is decided at the same moment a hit would be: when a dashing enemy comes within
reach, it asks the player. If the anchor dropped within the last 0.22 s, the enemy's
velocity is reversed before the two bodies touch, so the physics engine never sees a
collision, and the enemy goes into a long recovery without the bracing a landed ram gives
it. Any push the player took from an enemy that was already touching is cancelled.

What a kind leaves behind when it breaks is a table too (`SPLITS`). The simulation spawns
the pieces around the spot with an outward kick and the same hardening as the parent. They
are ordinary new enemies, so the arming time that covers every enemy's own landing also
keeps them out of the wave that made them.

A Hopper samples the membrane's vertical speed at points around itself each step; if any is
fast, it pushes off (up for the Hopper, down by the same impulse for the floor). After
landing it cannot hop again for a while, and its own landing is absorbed.

Enemies in later rounds are made from the same numbers pushed further (`hardened`): faster,
shorter wind-up and recovery, a slightly higher limit.

### How enemies break

Every ball knows how hard the floor is pushing on it. An enemy divides that by its own weight
to get a load in g and smooths it over a few steps. If the load passes the enemy's limit it
loses a plate, and with no plates left it breaks.

Measured peak loads on a Roller, lowest to highest over different timings:

| Action     | within 2 m | 3 m     | 4.6 m   | 6 m     | 8 m     |
| ---------- | ---------- | ------- | ------- | ------- | ------- |
| Full stomp | 2.9–3.9    | 2.7–3.0 | 2.4–2.7 | 2.1–2.5 | 1.9–2.1 |
| Half stomp | 2.5–3.2    | 1.8–2.2 | 1.7–1.9 | 1.5–1.8 | 1.5–1.7 |
| Jump       | 4.1–6.3    | 1.8–2.6 | 1.9–2.3 | 1.9–2.0 | 1.8–2.1 |
| Tap        | 1.4–2.0    | 1.4–1.7 | 1.3–1.7 | 1.2–1.5 | 1.3     |

The Roller's limit is 2.3, so a full stomp is dependable out to about four and a half metres
and nothing in the code says so; the reach falls out of the wave. Bigger balls feel a wave
less sharply, because their footprint averages it, so the Brute and the bosses have limits
just under 2. That effect is also why the bosses are only moderately larger and heavier than
a Brute: on a ball three times the player's mass, a full stomp read no higher than the ball's
own rolling about.

**Only the player's waves count.** A hit registers only while `waveLive` is set, which it is
for 2.2 seconds after the player releases a stomp or lands from a dive. A plain jump moves
the floor just as much as the figures above show, but it is not an attack and sets nothing. The
load itself is still the true contact force; the gate only decides _when_ it is allowed to
matter. Without it, enemies broke from their own rams, from hitting the rim, from each
other's landings and from the player's dent passing under them, and to a player that looked
random. Two narrower exceptions remain: an enemy is braced during and just after its own ram,
and it cannot lose a second plate within a short guard time.

What waves do _not_ do well is carry things sideways. A ball rides up and over a passing wave
and ends up almost where it started. Ring-outs come from ramming and from enemies caught near
a gap, not from waves sweeping the arena.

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
- At most twelve enemies are alive at once; later arrivals wait.
- Enemies drop in on a ring, never within five metres of the player.
- A fall costs a life only while a game is running. The player returns to the centre and
  cannot be staggered for two seconds.
- Threat, the amount by which enemies are hardened, rises from round to round. The three
  difficulty levels set where it starts, how far it climbs and how many lives there are.
  Bosses are tuned by hand and are not hardened.

### Arenas and tearing

An arena is a record in `sim/arenas.ts`: how to build its layout, where the player starts,
how far out enemies drop in, how far the floor reaches (for the camera and for placing
sound) and, for a clamped circle, the frame to draw round it. The layout builders in
`sim/layout.ts` share their handling of gaps, patches and the fit check. A test walks every
arena and checks that it builds, that the start is on open floor, and that the whole spawn
ring is on open floor that cannot break.

Switching arena rebuilds everything tied to one floor: the simulation, the membrane view,
the backdrop, the picker and the inspector. The Director, the audio engine and the HUD
carry over.

Glass is the one material that changes the layout while the game runs. After each step,
glass nodes are checked against their neighbours, and any pulled more than its limit apart
becomes void. Two details matter:

- **Loose shards go too.** A wide strike tears a ring and leaves the disc inside it attached
  to nothing. With nothing to pull it back it would sink without limit, so glass no longer
  connected to an anchor tears in the same step.
- **The view notices by itself.** `Membrane.layoutVersion` goes up whenever the layout is
  rebuilt, and `MembraneView.sync()` redraws its outlines when the number has moved, so no
  caller has to remember to tell it.

A reset mends the glass, so each game starts on a whole floor.

Bosses reuse this. `Membrane.breach()` voids every node within a radius, rim included,
through the same bookkeeping as a tear: the nodes are listed in `torn`, the layout version
goes up so the view redraws its outlines, and a reset puts back whatever each node was. The
simulation calls it when a boss's plates reach the marks in `BREACHES`, at the outer edge
on the far side from the boss, and reports a `breach` event so the hoop drawn around the
arena can be rebuilt with a matching gap.

### Upgrades and score

Upgrades are data (`sim/upgrades.ts`): a list, and one function that turns the levels taken
so far into a set of multipliers (`Boosts`). The player reads those multipliers wherever it
already used the matching number, so an upgrade is never a special case in the player's code.
The Director owns the levels and hands the player its boosts each step.

- After a cleared round the Director enters an `upgrade` phase and waits for `choose()`.
- Offers come from a small seeded generator, not `Math.random`, so the same game offers the
  same upgrades and a test can rely on it.
- Echo is the one upgrade with behaviour of its own: a released stomp queues weaker copies
  that fire later, through the same kick as the original.

The Director also keeps the score, since it already sees every enemy go and every round end.
The simulation counts how many enemies the live shockwave has taken and passes that along
with each one, which is all the chain bonus needs.
The high-score table is outside the simulation, in `ui/scores.ts`: pure functions for
inserting and validating entries, and a thin wrapper around the browser's storage that is
passed in, so the logic is tested without a browser.

### Training, settings and the gamepad

Training (`sim/training.ts`) is a list of lessons and a small class that watches the
simulation: it reads the events of each frame and a few numbers, decides whether the lesson
is passed, and keeps a practice enemy on the arena for lessons that need one. It runs while
no game is in progress, so falling off costs nothing, and it changes no rule. That keeps
it testable against the real simulation like everything else in `sim/`.

Settings (`ui/settings.ts`) follow the high-score table's shape: pure functions for
stepping and validating values, with storage passed in. Volumes scale the audio engine's
three buses; the graphics choice pins the quality governor or leaves it automatic.

The gamepad (`input/gamepad.ts`) is pure functions over the part of a browser `Gamepad`
that is read, so the dead zone and button mapping are tested in Node. `Controls` adds the
pad to whatever the keyboard gave.

### How the difficulty was set

Balance was checked by playing the whole campaign with scripted players, since a change that
looks harder on paper often is not. Two results from that process shaped the design:

- A player that did nothing at all once won every round, because enemies broke themselves on
  their own rams. That led to bracing, and later to the rule that only the player's waves
  count.
- A player that stood still and mashed stomp won without losing a life. That led to stomps
  costing energy, and to rams starting from outside a stomp's reach.

With the current numbers, a scripted player that sidesteps every ram perfectly wins on Easy
and loses around round 14 to 16 on Normal and Hard; one that only mashes stomp loses in
round 13; one that does nothing loses in round 1.

## Sound

Sound follows the same split as everything else: the simulation reports, and something
outside it reacts.

```
sim/        Simulation collects events as they happen: slam, jump, land, hit, windup, ...
              │  drainEvents(), once per frame
audio/      cues.ts    which music fits the game's phase; where a sound sits left to right
            score.ts   the music as data: which notes fall on which step
            engine.ts  the only file that touches the Web Audio API
```

- **Events, not polling.** A stomp lasts one simulation step, and a frame can cover several
  steps or none, so watching state from the render loop would miss things. Each step the
  player and the enemies leave short notes of what they did (`cues`); the simulation turns
  them into events with a position and hands them over when asked. The queue is capped, so
  it cannot grow if nothing is listening, and the simulation never depends on anyone doing so.
- **No audio files.** Effects are built from a few oscillators and filtered noise with
  pitch and volume envelopes. That keeps the game a single small download with nothing to
  license, and lets a sound be shaped by the event: its strength, its position, the size of
  the enemy.
- **The music is data.** `score.ts` is pure: given a step number and a mood it returns the
  notes that start there. It can be tested without a speaker (the layers build up as
  intended, the arpeggio stays inside its chord, the loop closes). The engine schedules
  those notes a little ahead of the audio clock, the standard way to keep time steady when
  the page itself is busy.
- **One limiter at the end.** Everything passes through a compressor, so a dozen enemies
  breaking at once cannot clip. The same sound also cannot start twice within 45 ms.
- **A meter for testing.** A tap after the limiter reports the peak output level. The browser
  tests use it to check there is real signal after a stomp and that it stays well below
  clipping, which is as close as an automated test gets to listening.

## Testing

| Level      | Tool                         | What it covers                                                                                                                                                                                        |
| ---------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit       | Vitest                       | The solver against known physics; contact; player moves; every enemy kind; rounds and difficulty; parries, chains and breaches; training; settings; gamepad mapping; reported events; the music score |
| End to end | Playwright                   | The built game boots in Chromium, takes keyboard input, breaks an enemy, pauses, loses and restarts, runs the training, changes settings, breaks the rim, and produces sound                          |
| Static     | TypeScript, ESLint, Prettier | Types, lint rules, formatting                                                                                                                                                                         |

All of them run in CI on every push (`.github/workflows/ci.yml`).
