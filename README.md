# TAUT

An arena action game for the browser where the floor is a stretched membrane with real wave
physics. You do not hit enemies directly. You stomp, the surface carries the wave, and the wave
does the work: it travels, bounces off the rim, slows down in heavy material and adds up with
other waves.

![The membrane test bench with two stomps interfering](docs/media/test-bench.png)

## Status

The game is being built in milestones. Only the first two are done.

| Milestone                                              | State       |
| ------------------------------------------------------ | ----------- |
| Project setup, tests, CI                               | Done        |
| Wave solver, membrane rendering, field inspector       | Done        |
| Bodies on the membrane, player controls, first enemies | Next        |
| Materials, tears, more enemies, upgrades, bosses       | Not started |

What runs today is a **test bench**, not a game: one arena (the Drum), a patch of gel, and a
mouse-driven stomp so the solver can be poked and inspected.

## Running it

Requires Node 22 or newer.

```bash
npm install
npm run dev
```

Then open the address Vite prints, normally http://localhost:5173.

### Controls

| Input                  | Action                                                  |
| ---------------------- | ------------------------------------------------------- |
| Hold left mouse button | Charge a stomp; release to drop it                      |
| Right mouse button     | Orbit the camera                                        |
| Mouse wheel            | Zoom                                                    |
| `F2`                   | Show or hide the field inspector                        |
| `Tab`                  | Switch the inspector between height / velocity / layout |
| `P`                    | Pause                                                   |
| `R`                    | Flatten the membrane                                    |

The field inspector draws the solver's arrays directly, one pixel per grid node, and reads out
the surface height, speed and slope under the cursor. It exists to prove that the waves on
screen are simulated and not painted on.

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
  sim/      wave solver, materials, arena layouts. No rendering code, runs in Node.
  core/     fixed-timestep loop
  render/   membrane mesh and shaders, backdrop, field inspector
  input/    mouse picking on the moving surface
  main.ts   wires it all together
tests/
  unit/     solver tests: wave speed, reflection, interference, energy, sampling
  e2e/      boots the built game in Chromium and drives it
docs/       design and technical notes
```

## Documentation

- [Game design](docs/GDD.md): what the game is and where it is going
- [Architecture](docs/ARCHITECTURE.md): how the code is organised and why
- [Wave solver](docs/WAVE_SOLVER.md): the physics model, the numerical method and what the tests check

## Tech

TypeScript, Three.js, Vite, Vitest, Playwright. All geometry, shading and effects are generated
in code; there are no imported models, textures or audio files.
