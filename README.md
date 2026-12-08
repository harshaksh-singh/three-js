# TAUT

An arena action game for the browser where the floor is a stretched membrane with real wave
physics. You do not hit enemies directly. You stomp, the surface carries the wave, and the wave
does the work: it travels, bounces off the rim, slows down in heavy material and adds up with
other waves.

![A full stomp breaking two Rollers](docs/media/prototype.png)

## Status

The game is being built in milestones. This is an early prototype.

| Milestone                                            | State       |
| ---------------------------------------------------- | ----------- |
| Project setup, tests, CI                             | Done        |
| Wave solver, membrane rendering, field inspector     | Done        |
| Player ball: contact with the floor, rolling         | Done        |
| Jump, charged stomp, dive, anchor                    | Done        |
| First enemy: the Roller                              | Done        |
| Second enemy, rounds, lives, win and lose            | Next        |
| More materials, tears, upgrades, bosses, more arenas | Not started |

What runs today: one arena (the Drum, with a patch of gel), the player ball with all its
moves, and Rollers that keep dropping in. There are no rounds, no lives and no way to win or
lose yet; the counters in the corner only keep score.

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
| `P`                       | Pause                                                   |
| `R`                       | Start over                                              |

### What to try

- Roll around and watch the dent follow you. Rollers slide into it.
- Charge a full stomp with a Roller within about four metres. It breaks.
- Try the same from across the arena. It survives: one wave is not enough at that range.
- Jump, then press stomp in the air to dive. That is two waves, one from the push-off and one
  from the landing.
- Open the inspector (`F2`) and compare it with the 3D view. It draws the solver's own arrays.

## How enemies die

Nothing in the game has a damage radius. A Roller breaks when the floor pushes on it with more
than three times its own weight, and that push is the real contact force from the simulation.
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
  sim/      wave solver, balls and their contact with the floor, player, enemies.
            No rendering code; runs in Node.
  core/     fixed-timestep loop
  render/   membrane mesh and shaders, ball views, backdrop, field inspector
  input/    keyboard and mouse
  main.ts   wires it all together
tests/
  unit/     solver physics, contact, player moves, Roller behaviour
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
