# SLAMWAVE

An arena action game for the browser where the floor is a stretched membrane with real wave
physics. You do not hit enemies directly. You stomp, the surface carries the wave, and the wave
does the work: it travels, bounces off the rim, slows down in heavy material and adds up with
other waves.

![The start screen](docs/media/start-screen.png)

## Status

The game is being built in milestones. This is a playable prototype: five arenas, seven kinds
of enemy including two bosses, and a twenty-round campaign that can be won or lost.

| Milestone                                            | State       |
| ---------------------------------------------------- | ----------- |
| Project setup, tests, CI                             | Done        |
| Wave solver, membrane rendering, field inspector     | Done        |
| Player ball: contact with the floor, rolling         | Done        |
| Jump, charged stomp, dive, anchor, energy            | Done        |
| Enemies: Roller, Hopper, Brute, Splitter; ramming    | Done        |
| Bosses: the Warden and the Tyrant                    | Done        |
| Twenty rounds, lives, difficulty, winning and losing | Done        |
| Upgrades between rounds, score, high-score table     | Done        |
| Five arenas, five floor materials, glass that tears  | Done        |
| Parry, chain bonus, bosses that break the rim        | Done        |
| Training mode, settings menu, gamepad                | Done        |
| Aimed slam, more enemies and bosses                  | Not started |
| Sound effects and music                              | Done        |

## How to play

**Goal:** survive all twenty rounds on the Drum. Break every enemy before they knock you off
the edge. A life is lost each time you fall. Round 10 and round 20 are boss rounds.

New to it? Press `T` on the start screen. Training walks through the controls one at a time,
with a Roller to practise on, and nothing is lost by falling off.

![Training](docs/media/training.png)

### Why enemies blast

- **Only your shockwaves break enemies.** Hold stomp and a ring grows on the floor around
  you. Let go, and the wave travels out through the floor. Enemies inside the ring get hit
  hard enough to shatter.
- **Closer is stronger.** The wave fades as it spreads. A full charge reaches about four and
  a half metres, half a charge about two, a quick tap breaks nothing.
- **A jump is not an attack.** It shakes the floor, and a Hopper will jump at it, which you
  can use to bait one. But only a stomp, or the landing from a dive, breaks anything.
- **Nothing else breaks them.** Not jumping, not bumping into each other, not hitting the
  rim, not you rolling past. If something shattered, one of your waves reached it.
- **Edges that glow brighter are closer to breaking.** An enemy's outline flares as the floor
  loads it.

### The enemies

| Enemy    | Looks like         | What it does                                           | How to beat it                               |
| -------- | ------------------ | ------------------------------------------------------ | -------------------------------------------- |
| Roller   | Pink, round        | Chases and rams                                        | One stomp                                    |
| Hopper   | Green, pointed     | Jumps over a wave it feels coming                      | Hit it again while it glows amber on landing |
| Brute    | Orange, large      | Rams harder; takes two hits                            | Two stomps                                   |
| Splitter | Teal, large        | From round 11. Breaks into three Mites                 | One stomp, then be ready for what comes out  |
| Mite     | Teal, tiny         | Fast and light. Cannot be hurt until it has landed     | A half stomp once it is rolling              |
| Warden   | Blue-white, ringed | Boss of round 10. Six plates. Its ram is nearly a fall | Stomp from close, then get out of its way    |
| Tyrant   | Violet, two rings  | Boss of round 20. Nine plates, and it jumps waves      | Stomp just after it lands                    |

Enemies get faster, quicker to ram and a little harder to break with every round.

Both bosses break the arena as they weaken. The Warden knocks a hole in the rim when it is
down to three plates, the Tyrant at six and again at three. The hole opens on the far side
from the boss, and anything can go through it, you included.

### Staying alive

- **Enemies ram.** They flash white and swell, then launch in a straight line. A hit knocks
  you back and takes your grip for a moment. Roll aside, jump over it, or hold anchor.
- **Parry.** Drop the anchor only in the last fifth of a second before a ram lands and the
  enemy is thrown back the way it came, dazed for twice as long as usual, and you get some
  energy back. The anchor has to have been up for half a second first, so mashing the key
  does not work.
- **Stomps cost energy.** The amber bar at the top drains with each stomp or dive and while
  you anchor, and refills when you do none of those.
- **Mind the gaps.** Most of the rim is clamped and will usually turn you back. The four
  glowing gaps have no rim: get knocked through one and you are gone.
- **Your dent pulls things in.** Enemies slide towards you, which gathers them for one stomp.

### Arenas

Pick one on the start screen with `Q` and `E`. Each plays the same twenty rounds.

| Arena          | Shape                                   | What is different                                        |
| -------------- | --------------------------------------- | -------------------------------------------------------- |
| The Drum       | Circle, clamped rim with four gaps      | The rim usually turns you back; the gaps do not          |
| The Raft       | Rectangle, clamped only at the two ends | The long sides have no rim at all                        |
| Whisper Hall   | Ellipse of drumskin                     | A stomp at one focus comes together again at the other   |
| The Ring       | Circle with a hole in the middle        | Nowhere is far from an edge, and waves travel the loop   |
| The Glasshouse | Circle with three panes of glass        | A hard stomp breaks the glass away, for you and for them |

![The Glasshouse](docs/media/glasshouse.png)

![The Raft](docs/media/raft.png)

### The floor

| Material  | Looks like       | How waves behave in it                                       |
| --------- | ---------------- | ------------------------------------------------------------ |
| Rubber    | Blue grid        | The ordinary floor                                           |
| Gel       | Violet, dotted   | Slow, and they die quickly: shelter, but your stomp dies too |
| Drumskin  | Pale, fine weave | Fast and long-lived: they cross the arena and come back      |
| Slack net | Green, wavy      | Very slow: they bunch up into steep crests                   |
| Glass     | Icy, hatched     | Like rubber, until it is stretched too far and tears         |

A torn piece of glass is gone until the next game. Anything standing on it falls.

### Upgrades

After each round you are offered three upgrades. Press `1`, `2` or `3` to take one; the next
round starts when you have chosen.

| Upgrade       | What it does                                                       | Times |
| ------------- | ------------------------------------------------------------------ | ----- |
| Echo          | Each stomp repeats a moment later at 60% strength. Catches Hoppers | 2     |
| Heavy Heel    | Stomps hit 15% harder and reach further                            | 2     |
| Deep Reserves | Energy refills 30% faster                                          | 3     |
| Quick Charge  | Stomps charge 20% faster                                           | 2     |
| Iron Grip     | A ram takes your grip for 35% less time                            | 2     |
| Ballast       | Anchoring uses 40% less energy                                     | 2     |
| Featherfall   | Jump 20% higher, and dives cost no energy                          | 1     |
| Second Wind   | Gain a life                                                        | 2     |

### Score

You score for every enemy (more for bigger ones, and half as much again for knocking one off
the edge), for each round cleared, and for lives left if you win. One shockwave that takes
several enemies is a chain: each enemy after the first is worth half as much again, up to
three times the usual at five. A parry scores a little too. Hard is worth more than
Normal, and Easy less. Your best eight games are kept in the browser and shown on the start
and end screens.

### Sound

Everything you hear is generated in the browser as the game runs; there are no audio files.

- **Effects** follow what actually happens: the thump of a stomp grows with its charge, a
  landing with how fast you came down, and sounds come from the left or right depending on
  where they are on screen. Bigger enemies sound lower.
- **Two sharp beeps** mean an enemy is winding up a ram. They are worth learning.
- **A rising hum** follows your charge, and a low rumble follows how much the floor is moving.
- **The music** is one piece in layers: calm on the start screen, bass and drums in a fight,
  faster and darker against a boss.
- Sound starts with your first key press, because browsers do not allow it sooner. `M`
  switches it off and on.

### Smoothness

The game draws at whatever rate your display runs, 60 Hz or higher, and motion stays even at
any of them. If your graphics card cannot keep up, the game lowers its render resolution a
step at a time until it can, and raises it again when there is room. Press `F2` to see the
current frame rate, the worst recent frame and the resolution in use.

### Difficulty

Chosen on the start screen with `1`, `2` or `3`.

| Level  | Lives | Enemies                                  |
| ------ | ----- | ---------------------------------------- |
| Easy   | 5     | Standard at first, somewhat tougher late |
| Normal | 3     | A little tougher from the start          |
| Hard   | 3     | Much tougher from the start              |

## Running it

Requires Node 22 or newer.

```bash
npm install
npm run dev
```

Then open the address Vite prints, normally http://localhost:5173.

### Controls

| Input                     | Action                                                        |
| ------------------------- | ------------------------------------------------------------- |
| `W` `A` `S` `D` or arrows | Roll                                                          |
| `Space`                   | Jump. Pushing off kicks the floor; landing hits it            |
| Hold left mouse or `F`    | Charge a stomp; release to slam. In the air: dive             |
| Hold `Shift`              | Anchor: twice the weight, a deeper dent, slow. Timed, a parry |
| Right mouse button        | Orbit the camera                                              |
| Mouse wheel               | Zoom                                                          |
| `F2`                      | Show or hide the field inspector                              |
| `Tab`                     | Switch the inspector between height / velocity / layout       |
| `Enter`                   | Start, or play again once a game is over                      |
| `1` `2` `3`               | Difficulty on the start screen; an upgrade between rounds     |
| `Q` `E`                   | Previous or next arena, on the start screen                   |
| `T`                       | Training, from the start screen. `N` skips a lesson           |
| `O`                       | Settings: volumes and graphics. `Esc` closes them             |
| `P`                       | Pause and resume                                              |
| `M`                       | Sound on or off (remembered)                                  |
| `R`                       | Back to the start screen                                      |

A gamepad works alongside the keyboard: left stick or d-pad to roll, `A` to jump, `X` or the
right trigger to stomp, `B` or either left shoulder button to anchor, `Start` to pause and `Y`
to start a game.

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
  sim/      wave solver, balls and their contact with the floor, player, enemies, rounds,
            training lessons. No rendering code; runs in Node.
  core/     fixed-timestep loop
  render/   membrane mesh and shaders, ball views, backdrop, field inspector
  input/    keyboard, mouse and gamepad
  ui/       lives, round banners, start and end screens, training, settings, high scores
  audio/    sound effects and music, synthesised with the Web Audio API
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

TypeScript, Three.js, Rapier, the Web Audio API, Vite, Vitest, Playwright. All geometry,
shading, sound and music are generated in code; there are no imported models, textures or
audio files.
