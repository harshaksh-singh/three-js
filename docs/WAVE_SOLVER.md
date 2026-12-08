# The wave solver

This note explains the physics behind the floor, how it is computed, and how the tests show it
is correct. The code is in [`src/sim/membrane.ts`](../src/sim/membrane.ts).

## The model

The floor is a thin membrane stretched flat. Each point can only move up or down. Call its
displacement from rest `h(x, z, t)`.

A stretched membrane pulls every point towards the average height of its surroundings. The
strength of that pull is the tension `T`. How quickly a point responds depends on how heavy the
membrane is there, its mass per area `ρ`. Adding drag and outside forces:

```
ρ · ∂²h/∂t² = T · ∇²h − ρ · γ · ∂h/∂t + load
```

| Symbol | Meaning                        | Unit  |
| ------ | ------------------------------ | ----- |
| `h`    | height above rest              | m     |
| `T`    | tension, the same everywhere   | N/m   |
| `ρ`    | mass per area, set by material | kg/m² |
| `γ`    | damping rate, set by material  | 1/s   |
| `load` | force per area from bodies     | N/m²  |

Waves in this model travel at `c = √(T / ρ)`.

### One tension, many densities

The game has materials with different wave speeds. They could have been given different
tensions, different densities, or both. This project fixes the tension (`TENSION = 648 N/m`)
and lets density vary: `ρ = T / c²`.

That choice matters because it makes the physics close up without extra rules:

- A material is fully described by two numbers, `speed` and `damping`.
- Slow materials are automatically heavy, so the same stomp moves them less.
- At a border between two materials, part of a wave reflects and part passes through, in the
  proportions real strings and membranes show. Nothing in the code handles borders specially.

| Material | Speed   | Density  | Damping | Character                       |
| -------- | ------- | -------- | ------- | ------------------------------- |
| Rubber   | 9 m/s   | 8 kg/m²  | 0.35 /s | waves carry across the arena    |
| Gel      | 4.5 m/s | 32 kg/m² | 3 /s    | waves slow down and die quickly |

## The grid

The membrane is stored as a square grid of nodes, `size × size`, `spacing` metres apart. Node
`(x, z)` is at index `z * size + x`. Each node has a height, a velocity, a cell type and a
material.

| Cell type | Meaning                                   | Effect on waves            |
| --------- | ----------------------------------------- | -------------------------- |
| `FREE`    | ordinary membrane                         | moved by the solver        |
| `PINNED`  | membrane clamped at rest height           | reflects waves upside down |
| `VOID`    | no membrane: outside the arena, or a tear | reflects waves upright     |

The outermost ring of the grid is always `VOID`. That lets the inner loop read all four
neighbours of any free node without checking bounds.

## The update

Each step does two passes over the free nodes.

**1. Velocity from the current heights**

```
pull      = Σ over the 4 neighbours that have membrane of (h_neighbour − h)
velocity  = (velocity + (c² · pull / spacing² + load / ρ) · dt) / (1 + γ · dt)
```

**2. Height from the new velocity**

```
height = height + velocity · dt
```

Three details carry most of the weight:

- **Order.** Velocity is updated first and the heights then use the _new_ velocity. Swapping
  the order, or updating both from old values, makes energy creep upwards until the
  simulation explodes. In this order energy stays bounded for as long as the game runs.
- **Edges fall out of the sum.** A pinned neighbour has height zero, so it pulls the node
  towards rest. A void neighbour is left out of the sum, so it does not pull at all. Those two
  rules are the whole implementation of both kinds of edge.
- **Drag is implicit.** Dividing by `1 + γ·dt` can only shrink the velocity, never reverse
  it. A very thick material cannot make the membrane overshoot, whatever its damping.

## The speed limit

An explicit update like this one is only stable if a wave cannot cross more than a fraction
of a cell per step. On a 2D grid the condition is

```
c · dt / spacing  ≤  1 / √2  ≈ 0.707
```

The left side is called the Courant number. Above the limit, the shortest wavelengths the grid
can hold grow at every step and the surface turns to noise within a fraction of a second.

`Membrane` computes the Courant number of its fastest material when it is built and throws if
the limit is exceeded, so an unstable material is a start-up error and never a mid-game
glitch. For the Drum (`spacing = 0.32 m`, `dt = 1/120 s`) the limit is about 27 m/s and rubber
sits at a Courant number of 0.23.

This is also why the simulation runs at a fixed 120 Hz and never at the frame rate: with a
variable `dt` the limit would move from frame to frame.

## Forces and impulses

Bodies act on the membrane through two calls. Both spread their effect over a circular
footprint with a smooth falloff, and both hand over exactly the amount they were given.

| Call           | Meaning                               | Used for                      |
| -------------- | ------------------------------------- | ----------------------------- |
| `applyImpulse` | an instant change of momentum, in N·s | stomps, landings              |
| `applyForce`   | a push in N that lasts one step       | weight resting on the surface |

The share each node gets is divided by its density. A 300 N·s stomp therefore always puts
300 kg·m/s into the membrane, but the heavy gel moves a quarter as fast as rubber under it.

## Reading the surface

`sample(x, z)` returns what a body at that point feels: height, vertical speed and slope. The
values are blended from the four surrounding nodes. Nodes without membrane are left out of the
blend, so readings stay sensible right up to an open edge, and a point more than half a cell
past the last node reports `VOID`: there is nothing to stand on.

Everything that will ever move in the game reads the floor through this one function.

## Energy

The membrane holds energy in two forms: motion (`½ρv²` per area) and stretch
(`½T|∇h|²` per area). `energy()` returns both.

One subtlety: because velocity is updated before height, the stored velocity belongs to the
instant half a step before the stored heights. Adding the two naively gives a total that
wobbles by a couple of percent even when nothing is being lost. `energy()` corrects for this
by pairing each current height difference with the one from a step earlier. Measured that way,
the energy of an undamped membrane is constant to better than 0.1 % over thousands of steps,
which is what the test suite checks.

## What the tests prove

The unit tests in [`tests/unit/membrane.test.ts`](../tests/unit/membrane.test.ts) check the
solver against known physics, not against its own earlier output.

| Property                     | Test                                                | Expected                  |
| ---------------------------- | --------------------------------------------------- | ------------------------- |
| Wave speed                   | a pulse travels for 1 s                             | 9 m ± 2 %                 |
| Shape is kept                | peak height after travelling                        | unchanged                 |
| Pinned edge                  | pulse reflects and returns                          | upside down               |
| Open edge                    | pulse reflects and returns                          | upright                   |
| Interference                 | two stomps together vs. the sum of each alone       | identical to 0.1 mm       |
| Material border              | pulse goes from speed `c₁` into `c₂ = c₁/2`         | −⅓ reflected, ⅔ passed on |
| Speed in the second material | transmitted pulse                                   | 4.5 m/s                   |
| Energy without damping       | 3000 steps                                          | constant ± 0.1 %          |
| Energy with damping          | decay over 2 s                                      | `exp(−γt)` ± 20 %         |
| Momentum                     | impulse across two materials and next to the rim    | all of it delivered       |
| Stability                    | random noise just under the speed limit, 4000 steps | stays bounded             |
| Over the limit               | material 2 % too fast                               | refused at start-up       |
| Repeatability                | same input twice                                    | bit-identical             |

The reflection and transmission figures come from the standard result for a wave crossing
between two media under the same tension:

```
reflected / incoming  = (c₂ − c₁) / (c₁ + c₂)
passed on / incoming  = 2·c₂ / (c₁ + c₂)
```

## Limits of the model

- Points only move vertically. The membrane does not stretch sideways and cannot fold over.
- The equation is linear, which is exactly why waves pass through each other and add up. Real
  rubber stiffens when stretched hard; this membrane does not.
- Slopes are assumed small. Very steep waves are still stable, but they are less physically
  accurate.
- Short wavelengths, only a few cells long, travel slightly slower than long ones. Stomp
  footprints are kept several cells wide so this is not visible in play.
