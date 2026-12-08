# TAUT

An arena action game for the browser where the floor is a stretched membrane with real wave
physics. You do not hit enemies directly. You stomp, the surface carries the wave, and the wave
does the work: it travels, bounces off the rim, slows down in heavy material and adds up with
other waves.

![Round one: a Roller and a Hopper closing in while a stomp charges](docs/media/prototype.png)

## Status

The game is being built in milestones. This is a playable prototype: one arena, two kinds of
enemy and eight rounds, with a start, a way to win and a way to lose.

| Milestone                                            | State       |
| ---------------------------------------------------- | ----------- |
| Project setup, tests, CI                             | Done        |
| Wave solver, membrane rendering, field inspector     | Done        |
| Player ball: contact with the floor, rolling         | Done        |
| Jump, charged stomp, dive, anchor                    | Done        |
| Enemies: the Roller and the Hopper, ramming          | Done        |
| Rounds, lives, winning and losing                    | Done        |
| More materials, tears, upgrades, bosses, more arenas | Not started |
| Sound                                                | Not started |

## How to play

**Goal:** survive all eight rounds on the Drum. Break every enemy before they knock you off
the edge. You have three lives; a life is lost each time you fall.

- **Your weapon is the floor.** Hold stomp to charge, release to slam. The wave breaks
  enemies within about four metres. A longer charge reaches further.
- **Enemies ram.** They flash white and swell for half a second, then launch at you. A hit
  knocks you back and takes your grip for a moment. Move aside, jump over it, or hold anchor
  to take it standing.
- **Rollers** (pink) just chase and ram.
- **Hoppers** (green) feel a wave coming and jump over it. They glow amber for about a second
  after landing, when they cannot jump again. That is when a second wave breaks them.
- **Your dent pulls things in.** Enemies slide towards you, which helps gather them for one
  stomp and hurts when you are near the rim.
- **Stomps cost energy.** The amber bar at the top drains with each stomp or dive and while
  you anchor, and refills when you do none of those. Mashing runs it dry.
- **Mind the gaps.** Most of the rim is clamped and will usually turn you back. The four
  glowing gaps have no rim: get knocked through one and you are gone.

## Running it

Requires Node 22 or newer.

```bash
npm install
npm run dev
```

Then open the address Vite prints, normally http://localhost:5173.

### Controls

| Input                     | Action                                                  |
| ------------------------- | ------------------------------------------------------- |
| `W` `A` `S` `D` or arrows | Roll                                                    |
| `Space`                   | Jump. Pushing off kicks the floor; landing hits it      |
| Hold left mouse or `F`    | Charge a stomp; release to slam. In the air: dive       |
| Hold `Shift`              | Anchor: twice the weight, a deeper dent, slow           |
| Right mouse button        | Orbit the camera                                        |
| Mouse wheel               | Zoom                                                    |
| `F2`                      | Show or hide the field inspector                        |
| `Tab`                     | Switch the inspector between height / velocity / layout |
| `Enter`                   | Start, or play again once a game is over                |
| `P`                       | Pause                                                   |
| `R`                       | Back to the start screen                                |

## How enemies die

Nothing in the game has a damage radius. An enemy breaks when the floor pushes on it with more
than 2.6 times its own weight, and that push is the real contact force from the simulation.
So a stomp's reach is whatever the wave physics makes it: strong close in, fading with
distance, stronger where two waves meet. Enemies also die by going over the edge.

## Scripts

| Command             | What it does                     |
| ------------------- | -------------------------------- |
| `npm run dev`       | Start the dev server             |
| `npm run build`     | Type-check and build to `dist/`  |
| `npm test`          | Unit tests (Vitest)              |
| `npm run test:e2e`  | Browser smoke tests (Playwright) |
| `npm run lint`      | ESLint                           |
| `npm run typecheck` | TypeScript, no output            |
| `npm run format`    | Prettier                         |

The first end-to-end run needs a browser: `npx playwright install chromium`.

## Project layout

```
src/
  sim/      wave solver, balls and their contact with the floor, player, enemies, rounds.
            No rendering code; runs in Node.
  core/     fixed-timestep loop
  render/   membrane mesh and shaders, ball views, backdrop, field inspector
  input/    keyboard and mouse
  ui/       lives, round banners, start and end screens
  main.ts   wires it all together
tests/
  unit/     solver physics, contact, player moves, enemies, rounds and lives
  e2e/      boots the built game in Chromium and plays it
docs/       design and technical notes
```

## Documentation

- [Game design](docs/GDD.md): what the game is and where it is going
- [Architecture](docs/ARCHITECTURE.md): how the code is organised and why
- [Wave solver](docs/WAVE_SOLVER.md): the physics model, the numerical method and what the tests check

## Tech

TypeScript, Three.js, Rapier, Vite, Vitest, Playwright. All geometry, shading and effects are
generated in code; there are no imported models, textures or audio files.
