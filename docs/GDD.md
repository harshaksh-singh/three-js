# SLAMWAVE: game design

**One line:** a 3D arena action game where the floor is a wave-simulated membrane, and every
kill comes from how you shape that surface.

**Platform:** desktop browser, keyboard and mouse. **Length:** one run of about 20–25 minutes.

## 1. Pillars

1. **The floor is the weapon.** Nothing has a damage radius. Enemies are thrown only by what
   the surface under them actually does.
2. **Real waves, readable waves.** Waves travel, reflect, bend and add up as physics says,
   and move slowly enough that the player can see them coming and plan around them.
3. **Depth from one system.** New enemies, materials and upgrades change how the same wave
   physics is used. They do not add separate mini-systems.

## 2. Related games

| Established idea                | Example                                 | What it does not do                             |
| ------------------------------- | --------------------------------------- | ----------------------------------------------- |
| Ball brawler on floating arenas | Deformers (2017)                        | Rigid floor; opponents are rammed directly      |
| Terrain deformation in combat   | Fracture (2008)                         | Ground is raised or lowered; nothing propagates |
| Knocking enemies off an arena   | Out of Space, ShieldMan                 | Guns or shields on a fixed floor                |
| Floors that fall away           | Neverfall, Abyssal Fall                 | Tiles drop on a timer                           |
| Wave simulation                 | waveSim (itch.io sandbox)               | No game built on it                             |
| Ground-pound shockwaves         | Platformers and hero shooters generally | A scripted radius, not a simulated wave         |

Two lessons from reviews of those games shape this design: Deformers was criticised for
lacking strategic depth, and Fracture's deformation was said to stay the same from start to
finish. Sections 5 and 8 are the answer to both.

## 3. Core loop

- **Moment (5 s):** read the surface, position, charge and aim a stomp, watch the wave travel,
  then reposition, anchor or jump.
- **Round (60–90 s):** a scripted wave of enemies. Clear it and pick one of three upgrades.
- **Arena (about 4 min):** three rounds, then an elite or a boss.
- **Run:** five arenas and a final boss, on three lives.
- **Between runs:** the save file unlocks more arenas and upgrades.

Enemies die by leaving the arena, falling through a tear, or being launched hard enough to
shatter on landing. The player loses a life the same ways.

## 4. Player

The player is the Weight: a small, dense ball.

| Verb                   | What it does to the physics                                |
| ---------------------- | ---------------------------------------------------------- |
| Roll                   | Body weight makes a moving dent; loose things roll into it |
| Jump                   | Waves pass underneath; landing is itself a stomp           |
| Stomp (hold to charge) | A ring wave; charge sets its strength and width            |
| Aimed slam             | A directional beam of wave energy                          |
| Anchor (hold)          | Become heavy: deeper dent, hard to throw, slow             |
| Parry (timed anchor)   | A ram that lands on a fresh anchor is thrown back          |

Stomps, dives and anchoring draw on one reserve of energy that refills when none of them is
in use. A full stomp takes most of it, so attacking and defending compete for the same
resource and neither can be held down forever.

A parry is the anchor dropped in the last 0.22 seconds before a ram lands. The enemy leaves
at half its ram speed, stays dazed for twice its usual recovery, and the player gets a
quarter of the energy bar back. The window only opens if the anchor has been up for half a
second, so it rewards reading the wind-up and not hammering the key.

The aimed slam is a short row of five impulses fired with small delays between them. The
delays steer the combined wave into a beam. It trades width for reach.

## 5. The floor

### Wave behaviour that matters in play

| Behaviour      | Where it comes from                    | How the player uses it                       |
| -------------- | -------------------------------------- | -------------------------------------------- |
| Propagation    | The wave equation                      | Attacks take time to arrive; lead the target |
| Reflection     | Pinned and open edges                  | Bank a wave off the rim to hit from behind   |
| Interference   | Waves add                              | Two crests meeting launch what one cannot    |
| Cancellation   | Waves add, with opposite sign          | Parry an incoming wave with a timed stomp    |
| Refraction     | Speed differs between materials        | Slow zones steepen and bend waves            |
| Standing waves | Rhythmic driving of a bounded membrane | Calm lines form between violent ones         |

A body leaves the surface only when the surface throws it hard enough. One ordinary wave is
tuned to be not quite enough for tougher enemies, so combining waves is required and not just
rewarded.

### Materials

| Material  | Wave behaviour           | Role                                            | Built           |
| --------- | ------------------------ | ----------------------------------------------- | --------------- |
| Rubber    | Baseline                 | Default floor                                   | Yes             |
| Drumskin  | Fast, low damping        | Waves travel far and come back                  | Yes             |
| Gel       | Slow, heavy damping      | Shelter that also swallows the player's attacks | Yes             |
| Slack net | Very slow                | Waves bunch up and steepen                      | Yes             |
| Glass     | Tears when overstretched | The arena shrinks as the fight escalates        | Yes             |
| Steel     | Pinned                   | Reflector; solid footing                        | As the rim only |

Glass tears where neighbouring nodes are pulled more than 0.355 m apart. That figure sits
between what a jump does to the floor (about 0.33) and what a full stomp does (about 0.38),
which is a narrow window: near the rim a plain jump can be enough.

## 6. Enemies

Every enemy reads the same surface data the player's body uses. A short list of active wave
fronts lets them estimate when a wave will reach them.

| Enemy    | Behaviour                              | Counter                                              |
| -------- | -------------------------------------- | ---------------------------------------------------- |
| Roller   | Chases; drifts downhill                | Lure it into your dent, then stomp                   |
| Brute    | A heavier Roller that takes two hits   | Two stomps; do not stand in front of it              |
| Hopper   | Jumps just before a wave arrives       | Two staggered waves; the second catches the landing  |
| Splitter | Breaks into three Mites                | Break it, then catch the Mites once they have landed |
| Surfer   | Rides crests to gain speed             | Stand in gel, or cancel the wave it rides            |
| Limpet   | Clamps down and becomes a pinned point | Reflect a wave into it while it moves                |
| Stomper  | Makes its own waves                    | Parry, or add your wave to its wave                  |
| Leech    | Slackens the floor around itself       | Kill it first, or use its slack zone                 |

Roller, Brute, Hopper and Splitter are built. A Splitter's Mites are tiny and so light that
the floor throws them about, but they cannot be hurt for a second and a half after they
appear, so the wave that broke the Splitter never takes them as well. Surfer, Limpet,
Stomper and Leech are not built.

### How enemies threaten the player

An enemy leaning on the player is harmless: its steady push is a fraction of the player's
braking force. So every enemy attacks by **ramming**.

1. Within a few metres it stops, flashes white and swells for about half a second.
2. It launches in a straight line at where the player was. It cannot turn mid-ram.
3. If it connects, the collision knocks the player back and the player loses grip briefly:
   no steering, no braking, and any charged stomp is lost.
4. It then coasts for a second, unable to steer, before chasing again.

The answers are all moves the player already has: roll aside during the wind-up, jump so it
passes underneath, anchor to take the hit without losing grip, or break it first.

### How the floor kills

Building the enemies showed what waves can and cannot do, and the kill rule follows from it.

- **Waves hit; they do not carry.** A ball rides over a passing wave and comes down close to
  where it was. Even a full stomp from two metres shoves a Roller only about a metre.
- **So enemies break under load.** Each enemy has a limit on how hard the floor may push on
  it, in multiples of its own weight. The push is the simulation's real contact force.
- **Only the player's waves count.** The floor jolts enemies for many other reasons: their
  own rams, the rim, each other, the player's dent rolling past. When those counted, enemies
  shattered for no reason a player could see. So a hit only registers for about two seconds
  after the player has attacked: a stomp, or the landing from a dive. A plain jump
  shakes the floor but is not an attack; it made the game too easy when it was.
- **Tougher enemies have plates.** A Brute takes two hits, the bosses six and nine, with a
  moment of safety after each.
- **Ring-outs are for ramming and for the rim.** An enemy caught near a gap has nothing to
  stop it.

### Bosses

Built so far, as tougher versions of the ordinary enemies:

- **The Warden** (round 10): a large Roller with six plates and a long wind-up. Its ram
  throws the player much further than any ordinary enemy's.
- **The Tyrant** (round 20): nine plates, the Warden's ram and a Hopper's jump. It can only
  be hurt in the window after it lands.

Both break the arena as they weaken: the Warden knocks a hole in the rim at three plates
left, the Tyrant at six and at three. The hole opens on the side furthest from the boss
(the second a quarter of the way round from the first), so it never drops the boss itself,
and it is one more way off for everything else on the floor.

Planned, and not built: bosses that change the arena in larger ways. **The Tuner** retunes sectors
and drives the floor into standing waves; **The Seamstress** cuts tears and stitches in new
materials; **Undertow** moves beneath the membrane.

## 7. Hazards and objects

Tears and open edges, burrs (spiked weights that roll into any dent), boulders, pegs (drive
one in to pin a point), tension pylons (stomp to retune a sector), pistons that push the floor
from below, and charges that explode as a point impulse.

## 8. Upgrades

After each cleared round the player picks one of three upgrades. Upgrades change numbers the
player's physics already uses, not only damage.

Built:

| Upgrade       | Effect                                                               |
| ------------- | -------------------------------------------------------------------- |
| Echo          | Each stomp repeats 1.3 s later at 60%, timed for a Hopper's recovery |
| Heavy Heel    | Stomp impulse up 15% a level                                         |
| Deep Reserves | Energy refills 30% faster a level                                    |
| Quick Charge  | Charge time down 20% a level                                         |
| Iron Grip     | Loss of grip after a ram down 35% a level                            |
| Ballast       | Anchoring costs 40% less energy a level                              |
| Featherfall   | Jump 20% higher; dives are free                                      |
| Second Wind   | One more life                                                        |

Planned, and waiting on mechanics that do not exist yet: Phased Heel (a narrower, longer
aimed slam), Counterphase (a wider parry window), Peg Belt (carry two pegs) and Tuning Fork
(show where waves will focus).

### Score

Points per enemy by kind, half as much again for a ring-out, a bonus per round that grows
with the round's number, and a bonus per life left on winning. A shockwave that takes more
than one enemy pays half as much again for each one after the first, up to five; a parry
pays a small fixed amount. Difficulty scales all of it.
The best eight games are kept in the browser.

## 9. Arenas

All five are built. An arena is data: a floor shape, a material map, where the player starts
and how far out enemies drop in.

| Arena          | Shape and edges                          | What it teaches                                |
| -------------- | ---------------------------------------- | ---------------------------------------------- |
| The Drum       | Circle, clamped rim with four gaps       | Reflection; the rim saves you, the gaps do not |
| The Raft       | Rectangle clamped at the short ends, gel | No rim on the long sides; damping              |
| Whisper Hall   | Ellipse of drumskin                      | A stomp at one focus converges at the other    |
| The Ring       | Circle with a central hole, slack net    | Waves travel the loop; edges on both sides     |
| The Glasshouse | Circle with glass panes                  | Tearing; the floor itself is at stake          |

Planned and not built: the Great Drum, a larger arena for the final boss.

## 10. Look and sound

- **Look:** dark science fiction. A black void, a deep blue membrane drawn with a fine
  luminous grid, and colour that tracks real motion: cool cyan at rest, hot pink where the
  surface is fast or steep, amber at the extremes. Gel is violet. The pinned rim is dark
  plating with a lit seam.
- **Sound:** synthesised in the browser, with no audio files. Effects are driven by what the
  simulation reports: a stomp's thump scales with its charge, a landing with its speed of
  impact, and each sound is placed left or right by where it happened. The two beeps before
  a ram are the one sound that matters for play, and they always come with the white flash,
  so the game stays playable with sound off. The music is a single piece in layers that
  follow the game: a pad and slow arpeggio on the menu, bass and drums in a fight, and a
  faster, darker variation for bosses.
- **Assets:** everything is generated in code.

## 11. Scope and order of work

The first target is a small playable slice that answers one question: is fighting with real
waves fun?

**Minimum playable version**

- One arena (the Drum) with rubber and gel
- The wave solver and two-way contact between bodies and the floor
- Roll, jump, charged stomp, anchor
- Roller and Hopper
- Five rounds, three lives, a basic interface, restart
- A debug view of the raw field

It passes if a Hopper can be killed on purpose with two timed waves, repeatedly; if no enemy
is ever moved by anything except the floor or another body; if it holds 60 fps; and if playing
one round makes you want another.

**Milestones**

| #   | Content                                          | State                                |
| --- | ------------------------------------------------ | ------------------------------------ |
| 0   | Project setup, tests, CI                         | Done                                 |
| 1   | Wave solver, membrane rendering, field inspector | Done                                 |
| 2a  | Player ball, movement, contact with the floor    | Done                                 |
| 2b  | Jump, landing, charged stomp, dive, anchor       | Done                                 |
| 2c  | The Roller                                       | Done                                 |
| 2d  | The Hopper, rounds, lives, win and lose          | Done                                 |
| 3   | More materials, tears, pegs, remaining enemies   | Part: materials, tears, the Splitter |
| 4   | Aimed slam, parry, upgrades, save                | Part: parry, upgrades, high scores   |
| 5   | Five arenas, the Tuner                           | Part: five arenas                    |
| 6   | The Seamstress, Undertow, ending                 |                                      |
| 7   | Audio, menus, tutorial, visual polish            | Part: audio, settings, training      |
| 8   | Balance, performance                             | Part: adaptive resolution            |

Work stops after milestone 2d until the minimum version has been played and judged. If time
runs short later, the cut order is: Undertow, the aimed slam, the Ring, the Leech.

## 12. Risks

| Risk                       | Mitigation                                                       |
| -------------------------- | ---------------------------------------------------------------- |
| Body contact is unstable   | Capped stiffness, damping, 120 Hz step, load limits              |
| Waves are hard to read     | Slow wave speeds, grid lines, motion-driven colour               |
| Interference is too subtle | Launch thresholds that one wave cannot reach; Echo upgrade early |
| Parry feels unreliable     | Generous window; judged near the player, not everywhere          |
| Enemies dodge unfairly     | Per-enemy reaction delay and error, tuned by playtest            |
| Scope                      | The playable slice comes first; the cut order above              |
