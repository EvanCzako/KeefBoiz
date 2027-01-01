# KeefBoiz: project context

Background for picking this project up in a new session. The code is the source of truth. This file covers what is hard to see from it: goals, rules, decisions and pitfalls. Update it when those change.

## What it is

A top-down, pixel-art action game that runs in the browser, with procedurally generated, partly destructible maps. The tone is silly (see the fish grenade).

**Stack:** TypeScript, Phaser 4, Vite, Vitest. All art is drawn in code at startup; there are no image or sound files.

```
npm run dev     # play at the printed URL; add ?seed=42 for a specific map
npm test        # Vitest, takes a few seconds
npm run build   # type check, then build to dist/
```

**Controls:** WASD or arrows move, mouse aims and shoots (hold to keep firing), Q switches weapon, E uses the nearest door, lamp, chair, toilet, bed, bath, fridge, outhouse, TV or radio, M hides or shows the minimap, R makes a new map.

## Architecture

**The main rule: `src/sim/` holds the game rules and must never import Phaser or touch the DOM.** `src/game/` draws the simulation and collects input. This is what makes tests simple and co-op possible.

- `Simulation.step(inputs)` advances one fixed tick (60 per second). It takes a map of player id to `PlayerInput` and returns a list of `SimEvent`s.
- `PlayerInput` is plain data, so it can be sent over a network. `interact` and `switchWeapon` are true only on the tick the key was pressed.
- `GameScene` reacts to events for one-off effects (debris, shake, puddles), and reads simulation state every frame for everything that moves, interpolating between ticks.
- `GameScene` never steps the simulation itself. It calls `session.advance(input)` once per tick, and doesn't care whether the game is running here (`HostSession`, also used for solo play) or on a friend's computer (`GuestSession`).
- Randomness in the simulation comes from seeded generators, never `Math.random()`. Map generation and npc behaviour use separate ones.
- Purely cosmetic choices (tile looks, villager outfits) are made in `src/game/` by hashing position or id with the seed, so both players see the same. Passing effects (particles, shake) can use `Math.random()`.

### `src/sim/`

| File | Contents |
|---|---|
| `simulation.ts` | `Simulation`: players, movement, collision, bullets, grenades, gas, explosions, interaction. Also the input and event types |
| `world.ts` | Tile types, tile hit points, the `World` grid and its props |
| `generate.ts` | Cave generation, and the order everything is generated in |
| `layout.ts` | Where clearings, houses and lakes go |
| `structures.ts` | How a house or lake is built from tiles |
| `rows.ts` | Rows of houses lined up along a sidewalk |
| `farms.ts` | Server farms: the compound's shape, fence, equipment and yard |
| `rooms.ts` | Floor plans: closets and side rooms in bigger buildings |
| `props.ts` | Prop types (hit points, hitboxes) and where they are placed |
| `furniture.ts` | Everything inside houses, and which rooms are bathrooms, bedrooms and so on |
| `rugs.ts` | Where rugs lie |
| `barrels.ts` | Where explosive barrels go |
| `wild.ts` | Outhouses, benches, boulders, stumps, logs, mushrooms, reeds and lily pads |
| `ground.ts` | `isClearGround`: whether something solid can go on a tile outdoors. Shared by the two above |
| `sconces.ts` | Lanterns on the outside walls of some houses |
| `paths.ts` | Worn paths joining the spawn, clearings, open areas and front doors |
| `plants.ts` | Grassy regions, and the trees and bushes in them |
| `npcs.ts` | Villager spawning and decisions: strolling, noticing danger, fleeing, hiding. `Simulation` moves them and works their doors |
| `navigate.ts` | Routes for villagers (`explore`), and what they can see (`canSee`) |
| `heap.ts` | The queue that `navigate.ts` and `paths.ts` share |
| `weapons.ts` | Weapon stats, explosion and gas settings |
| `health.ts` | How much players can take, recovery, and how long fainting lasts |
| `sickness.ts` | Nausea and vomiting, shared by players and npcs |
| `daylight.ts` | Whether a seed is a day or night map |
| `rng.ts` | Seeded random numbers |

### `src/game/`

| File | Contents |
|---|---|
| `GameScene.ts` | The Phaser scene: input, event effects, camera, light sources, plants swaying, water, prompts. `DEPTH` lists the drawing order |
| `shadows.ts` | Shadows of props and characters: slanted outlines by day, patches at night |
| `Ambience.ts` | Fireflies, dust, falling leaves, embers, smoke, glints on water, bits of grass underfoot |
| `roomLight.ts` | Light from floor lamps, open fridges, TVs and sconces, stopped by walls but not by windows, open doors or holes |
| `FarmLights.ts` | The glow inside server farms |
| `Darkness.ts` | At night, dims the scene, except around lamps, fires, explosions, players, muzzle flashes and shots in flight. `AMBIENT` sets how dark |
| `CharacterView.ts` | Shared character animation: facing, walk, idle, vomiting, green tint |
| `PlayerView.ts`, `NpcView.ts` | Add the held weapon, muzzle flash, wading, sitting and sleeping; and the health bar, hurt flash and death |
| `GrenadeView.ts`, `GasView.ts` | The thrown fish and its cloud |
| `LooseBarrelView.ts` | A pierced barrel flying about |
| `ThrownSawView.ts` | A thrown chainsaw |
| `tileset.ts` | Tile art, and choosing a tile's frame from its neighbours |
| `characterArt.ts`, `propArt.ts`, `weaponArt.ts` | The other art, much of it as rows of characters |
| `farmArt.ts` | Server farm equipment, yard and fence |
| `treeArt.ts` | Tree species, and drawing clumps of leaves |
| `rugArt.ts` | Rug patterns, at any size |
| `hearts.ts` | The player's health, drawn on a small canvas in `index.html` |
| `Minimap.ts` | The whole map in the corner, on another canvas in `index.html`: tiles, trees, wells, campfires, villagers, players and the part on screen. It keeps its own picture of the ground, updated by `refresh` |
| `rubbleArt.ts` | What each kind of prop leaves behind when destroyed |
| `textures.ts`, `pixels.ts` | Turn the art into Phaser textures |

The on-screen text (controls, weapon, seed) and the co-op panel are plain HTML in `index.html`.

### `src/net/` and `src/coop.ts`

| File | Contents |
|---|---|
| `protocol.ts` | The messages, and turning a simulation into a snapshot and back. No Phaser or networking |
| `sessions.ts` | `HostSession` and `GuestSession` |
| `room.ts` | PeerJS: opening and joining rooms by code. The only file that knows about WebRTC |
| `../coop.ts` | The co-op panel, joining from `?join=CODE`, and what happens when someone leaves |

How co-op works:
- The host runs the only real simulation. The guest generates the same map from the seed, then applies a message per tick: a full snapshot of everything that moves, the tiles and props that changed, and the events.
- The guest never steps its copy. Anything new in the simulation that the guest needs to see must be added to `Snapshot` or `WorldChanges`. Npcs are packed into tuples, so new `Npc` fields aren't sent automatically.
- `applySnapshot` updates objects in place, because views hold references to them.
- The guest holds about 3 ticks in a buffer to smooth out uneven arrival. There is no prediction, so their own movement lags by the round trip plus that buffer (about 100 ms on one computer).
- Browsers pause hidden windows, so the game freezes for both when the host's is hidden or fully covered.
- `tests/coop.test.ts` connects the two sessions without a network.

## How the game works now

- **Map:** 96x96 tiles of 16px. Caves are generated first, then clearings are dug, then structures, props, furniture, server farm equipment, paths, then grass and plants, sconces, barrels, and last outhouses and wild things. Most houses cluster in the clearings, around a well or campfire.
- **Tiles:** dirt, stone, wood, brick and steel take several hits, windows take one, and bedrock can't be broken. Doors can be opened or shot down. Players wade through water at under half speed (`WADING_SPEED`), and can still shoot. Villagers stay out of it, and bullets fly over. Some lakes have a pier, which is ordinary dry ground.
- **Houses:** about half are wood and half brick, and each is all one material. Wooden walls break in 4 shots or one direct rocket. Brick takes 10 shots or two rockets. Each material has its own window tile, so that window frames keep matching when the walls around them are gone; use `isWindow` to check for either.
- **Large buildings and rooms:** about a third of houses have a side of 9 to 13 tiles, and most of those have one or two side rooms (`planRooms`). Each opens onto the main room, where the front door always is. `world.rooms` lists them: a room includes the outer walls beside it, but not its dividing walls, so that broken walls show the right floor. Inner doors are their own tiles (`Tile.InnerDoor`, `Tile.InnerDoorOpen`), slim and pale where front doors are sturdy and strongly coloured. Each kind has three designs (`DOORS` in `tileset.ts`), picked by hash per building; use `isClosedDoor` and `isOpenDoor` to check for either kind.
- **Rows:** about nine maps in ten have one or two straight sidewalks, across or down the map, with two to four houses on one side or two or three on each, their fronts in line and every front door opening onto it. They're placed after the clearings and before the stray houses, so the villages don't change. `layout.rows` lists them, and their houses are in `layout.buildings` too. `Tile.Sidewalk` counts as outdoors; only the row's own street lamps are placed on it, and worn paths join up with it.
- **Server farms:** exactly one on every map, placed after the villages and before the rows, digging into rock if it has to (`FARM_ATTEMPTS`). `layout.farms` has each one's building, compound and gate. The building is made by `buildHouse` from `STEEL`, so it has side rooms like a house, but it's listed in `world.serverFarms` instead of `world.buildings`, which keeps villagers, furniture, sconces and so on out. `buildingAt` covers both. `Tile.Steel` is the toughest breakable tile (40, against brick's 10), and `SteelWindow` and `SteelDoor` are tougher than ordinary ones; fish don't go through the glass. Their floors and doors are the last entries of `INDOOR_FLOORS` and `DOORS`, which houses never get.
  - *Equipment* (`isEquipment`): rows of racks and mainframes with aisles between, and desks with computers in a side room if there is one. Their pictures change slowly. There are at least 10 racks and 3 computers wherever they fit.
  - *Fence:* props, three kinds only because their hitboxes differ. It stops people and rockets, but `stopsShots` lets bullets through. The gate is always an open gap. The yard is `Tile.Sidewalk`, which keeps plants, barrels and other props off it.
  - *Glow:* `FarmLights` has a few lights per room, in one of four colours per farm, not one per rack. Each fades as the equipment near it is destroyed. It pulses very slightly and slowly, to avoid flashing.
- **Day and night:** half of all seeds are each (`isNight`). Night has `Darkness`. Day has a brighter copy of the ground tiles (`paintDayTileset`), slanted shadows, and lamps that start switched off. New ground art should be drawn in night colours; the day version is worked out from it.
- **Lighting:** at night, `Darkness` fills a small texture with `AMBIENT`, adds a `Glow` for each light, and multiplies it over the scene. To make something light its surroundings, yield a glow for it in `GameScene.glows()`. Whatever should stay bright itself goes above `DEPTH.darkness`. Only floor lamps, fridges, TVs and sconces (`room` in `LIGHTS`) are stopped by walls: `roomLight.ts` works out each one's light once, and again when a door or wall nearby changes (`relightRooms`). House walls are lit a whole tile at a time, but light fades out over `ROCK_DEPTH` into rock, so that its edge isn't a staircase. Street lamps, fires and players shine through walls.
- **Particles:** `Ambience` only makes them in or near the view, up to `MAX_MOTES`. They and all lighting are cosmetic, so they aren't sent in co-op.
- **Swaying plants** switch between drawings with their upper rows shifted (`swayTexture`), rather than rotating, which would blur the pixels.
- **Indoor floors:** each building has one of `INDOOR_FLOORS` in `tileset.ts`, picked by hash, and its side rooms always have a different one. The user picked these, and turned down checkered tiles and cobbles. That's only a look: they're all `Tile.WoodFloor`, and `world.buildingAt` and `world.roomAt` say which building and side room a tile belongs to.
- **Props:** trash cans, lamps, crates, wells and campfires are solid. Bushes are not, and bullets damage them on the way through. Everything can be destroyed, leaving rubble in matching colours that stays until the map changes (cosmetic, so a guest who joins later doesn't see older rubble). One lamp in three flickers.
- **Furniture:** about two houses in three have some: tables (always with a chair), chairs, beds, floor lamps, wardrobes, and at most one fridge per house. They are ordinary solid props, and floor lamps switch on and off like street lamps (`isLamp` covers both). Wardrobes and fridges always stand against a wall above them, facing down the screen, with open floor in front. Fridges start closed, and give off light blue light while open. `prop.on` means lit for lamps and open for fridges and outhouses, switched on for TVs and radios, and `isSwitchable` covers them all but sconces. Placed after the other props, so changing furniture doesn't move them.
- **Explosive barrels:** groups of one to three, 5 to 7 groups a map. The first shot sets one alight (`prop.on`), and it explodes exactly like a rocket after `BARREL_BURN_TICKS`, or at once on the third shot. Another explosion sets it off after `BARREL_FUSE_TICKS`. `PIERCE_CHANCE` of the time, that first shot tears a hole in its side instead: the prop is replaced by a `LooseBarrel`, which is pushed about by its own flame and bounces off walls, props and people until it explodes. Groups are kept too far apart to set each other off, so that chains stay short.
- **Sconces:** on about two houses in five, by the front door where possible, and never on the back wall, which can't be seen. They're lamps (`isLamp`), but sit on a wall tile, facing outwards: `groundTile` gives the open tile in front, where their light starts. The user doesn't want them to be interactable: they're lit at night and off by day. They can only be shot from the front, and fall when their wall does.
- **Paths:** `Tile.Path` is only a look; it plays like bare floor. One search outwards from the spawn finds the easiest way back from everywhere, so routes merge like a tree. Main paths are two tiles wide, and those to doors are one. Grass and new plants keep off them.
- **Plants:** five species of tree (cosmetic, picked by hash) and dead trees. Only the trunk is solid. They grow mostly on `Tile.Grass`, with a few on bare floor, and never where they'd hide a building or another prop. Trees go see-through while the local player is behind them. Walls broken inside a meadow leave bare floor.
- **Sitting:** E beside a chair sits down; Moving gets up on the side they push towards, or as near to it as there's room for; E puts them back where they came from. While seated, a player's position is the middle of the chair, which is inside a solid prop, so use `standingSpot` for anywhere that needs open ground. They can still shoot.
- **Beds** are two props, because there's one prop per tile: `bed` (the head, with the pillow, against a wall) and `bedFoot` below it. The foot passes any damage on to the head, and they're destroyed together. Lying down is a `Seat` like a chair's, with the player drawn between the two halves, which tucks them in. They can't shoot there (`isLyingDown`).
- **Bathrooms:** one side room in some houses has only a toilet and a bath. Toilets work like chairs, and baths like beds: `bath` and `bathFoot` (`footKind` and `isFoot` cover both pairs). Breaking either leaves a cosmetic leak, which sprays and floods the floor nearby (`springLeak`).
- **TVs and radios** start off. A TV faces down from a wall, usually with a chair two tiles in front, and gives off a faint light. Its picture changes slowly, and its light not at all, to avoid flashing. A radio only shows notes, as the game has no sound.
- **The E key** uses the nearest thing in reach, but favours what the player is aiming at when two are about equally close (`AIM_PREFERENCE`), such as a TV and the chair in front of it.
- **Rugs** aren't props, since they cover several tiles and things stand on them. `world.rugs` lists them, purely for show. They aren't drawn on carpet or mosaic floors (`suitsRug`), where the patterns clash.
- **Outhouses:** beside about one house in four. The door opens (`prop.on`), but nobody can go in. Destroying one releases the same gas cloud as a fish grenade.
- **Benches:** three to six on most maps, on grass with trees around, by a path or water where possible. They face any of the four ways. Each is two props, each a seat of its own: `benchLeft` and `benchRight`, or `benchTop` and `benchBottom` when it faces left or right. They break together (`otherHalf`, which covers beds and baths too). Whoever is sitting on one can shoot across the other half, and thrown fish pass over benches.
- **Wild things:** boulders, stumps and logs are solid. Mushrooms, reeds and lily pads aren't, and shots pass over lily pads. Mushrooms grow in clumps by rock and rotting wood, and glow faintly at night only. Reeds and lily pads are the only props on water.
- **Weapons:** fists (what players start with), gun, rocket launcher (area damage), chainsaw and fish grenade (bounces, breaks windows, then releases gas that makes people vomit). Ammo is unlimited. Blasts and gas ignore walls.
- **Fists:** each punch hits the first thing within about a tile, and knocks villagers back a little. They break glass and props, but no other walls. They make no noise, so only villagers who see someone get hurt are alarmed. The hands take turns (`PlayerView.punch`), purely for show.
- **Chainsaw:** runs while fire is held, cutting whatever is along its blade every few ticks. A double tap (two presses within `CHAINSAW.doubleTapTicks`, worked out in the simulation from `fire`) throws it: a `ThrownSaw` spins through people, breaks or bounces off everything else, then lies still and fades. The player has another after a second. It sends `sawed` events for extra blood: a spray, splats on the ground and a bloody blade. The user wants only a little extra. It never hurts players.
- **Villagers:** neutral, 5 health. They stroll to spots near home, along real routes. About half have their own house (`npc.house`, at most two to each) and divide their time between being in it and around it, until under 70% of its outer walls are standing (`isHabitable`). The rest live outdoors.
  - *Noticing:* they hear shots, chainsaws and explosions, from further off if they can see what made them (`Simulation.alarms`). Burning barrels, gas and someone else being hurt have to be seen. Walls and closed doors block their view, but windows don't.
  - *Fleeing:* they run to an undamaged house if there's one handy, anyone's but with a slight preference for their own, or else out of sight, keeping clear of the danger and any gas on the way. They think again if the danger moves towards where they're going.
  - *Fear:* lasts 9 to 14 seconds (`fearTicks`), starting again with each new danger. They also fear the player behind it (`npc.fears`), and run from them on sight (`watchForPlayers`), which starts that fear again. Each player is feared separately: in co-op, one who has done nothing is ignored. `Simulation.blame` keeps track of whose doing everything is, including what it sets off, such as barrels and gas. They calm down early if everyone they fear is a long way off, then walk home.
  - *Hiding:* they run again if they're found: by being seen outdoors, or by a player they fear coming into the house. Being looked at through a window doesn't count. Someone standing in the only doorway traps them, so they back away and slip past once there's room.
  - *Doors:* they shut any they go through. Calm villagers don't go into houses other than their own.
  - They don't yet remember who hurt them, or react to a player who is only aiming at them.
- **Health:** players have 10 points, shown as five hearts (`hearts.ts`). Explosions, flying barrels and gas hurt them just as they do villagers, including their own rockets. Bullets don't hit players. They recover slowly after six seconds unhurt (`health.ts`).
- **Fainting:** at no health they stagger, fall over and see stars. After `FAINT_TICKS` the same map restarts from scratch (`Simulation.isOver`, `onLevelLost`). In co-op that only happens once both are down; otherwise the one who fainted gets up again at the spawn.
- Gas also makes players vomit, which slows them and stops them attacking.

## Things to preserve

- **Every dry walkable tile must be reachable from the spawn without wading** (treating closed doors as passable). Structures clear a one-tile path around themselves, and `wouldBlockPath` in `props.ts` rejects solid props that could close a gap. After changing generation, check this over a few thousand seeds, not only the 100 in the tests.
- **Generation order affects every map.** Adding or removing a random call changes everything generated after it for existing seeds. That's acceptable at this stage, but worth mentioning to the user.
- **Rock boundaries are overlays.** Harder rock reaches into softer rock through extra map layers (`blendFrame`), so `refreshTile` has to update those along with the tile itself.
- **`isSolid` and `isDryLand` are not opposites.** `isSolid` means a wall: it stops everyone and bullets, and is used for drawing edges. Water is neither solid nor dry land. Neither check includes props.
- **Side or front door?** `runsNorthSouth` in `tileset.ts` relies on outdoor ground (`isOutdoors`: floor, grass, path or sidewalk) being directly outside houses, and on broken house walls becoming `Tile.WoodFloor`. Inner doors use `leadsSideways` instead, which checks which side their room is on. Any new outdoor ground tile must be added to `isOutdoors`.
- **Bullets start in line with the player's centre**, not at the gun. The picture starts at the barrel and blends onto the true path, so aiming stays exact.
- Characters face where they aim, not where they walk, and walk backwards when retreating. The exception is sitting: then they face the way the chair does, and only the weapon follows the aim.
- `world.ts` and `props.ts` import each other. That works because neither uses the other while loading.

## Preferences the user has expressed

- Art stays pixellated and generated in code, with distinct tile types and random variety within each.
- Screen shake should be subtle. It has been reduced twice; `SCREEN_SHAKE` in `GameScene.ts` scales all of it.
- Generation should look deliberate: buildings mostly in clusters, lamps mostly near buildings, trash cans and crates uncommon, with cans only beside buildings or lamps. "Tends to", not strict rules.
- Every building starts whole and undamaged, with nothing growing inside. There used to be ruins, which the user had removed.
- Furniture shouldn't stand right by a front door: `ENTRANCE_REACH` keeps two tiles clear inside it.
- Furniture shouldn't bunch up: tables in one room are kept apart (`TABLE_SPACING`), since each brings its own chairs.
- Windows are mostly glass, with a slick, reflective look (`drawGlass`), and door edges match wall edges.
- They like how dark the night maps are.
- Fridge light should be faint. The first version was "way too bright".
- The character is meant to look slightly cross-eyed from the front. Don't "fix" it.

## Things to be careful with

- **Rapid flashing.** The gun's light is weak and fades for longer than the time between shots, so that holding the trigger doesn't strobe. Keep it that way. Likewise, `GROUP_SPACING` in `barrels.ts` stops long chains of explosions.

## Checking changes

Run the tests and the build, and also look at the result in a browser, since the tests don't cover rendering. In dev mode the Phaser game is available as `window.game`:

```js
const scene = game.scene.getScene('game');
scene.sim; // the Simulation
scene.me;  // the local player: set x and y to teleport
```

Headless Chrome driven by `puppeteer-core` (installed outside the project) has worked well for real key presses and screenshots. On this Mac, launch it with `--use-angle=metal --enable-gpu --ignore-gpu-blocklist`; without those it draws in software, which is slow enough to look like a bug in the game. Vite refuses to start a second dev server for the same project, so if one is already running, use it and don't stop it.

## Plans

**Private two-player co-op.** Room codes and the basic game work (see `src/net/`). Agreed order for the rest:
- Done: two windows on one computer, and two computers on the same Wi-Fi (`npm run dev -- --host`).
- Now: GitHub Pages, for playing over the internet. `.github/workflows/deploy.yml` tests, builds and publishes every push to `main`, to https://evanczako.github.io/KeefBoiz/. As of 2026-12-30 the user has made the repository private for now, so the site is down (404); that's expected. Commits use their GitHub noreply address, to keep their email private.
- Then smoothing: the guest predicting their own movement, and possibly a TURN relay for networks that block direct connections.

**Graphics.** The user is working through a list of ideas and choosing the order. Done: darkness, shadows, weapon lights, ambient particles, window light, swaying plants, water. Left, with their numbers on that list:
- 8: wall shading (longer wall shadows, darker inside corners)
- 9: footstep dust on paths (rustling grass is done)
- 10: weapon feedback (shell casings, sparks off stone, splinters off wood)
- 11: finishing touches (faint vignette, warmer villages and cooler caves)

Also raised: cloud shadows drifting over day maps, and real shadows cast by walls, which would be a much bigger job.

**Suggested, but not agreed:** hostile enemies, a flashlight, roofs that hide interiors, loot, sound.
