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

**Controls:** WASD or arrows move, mouse aims and shoots (hold to keep firing), Q switches weapon, E uses the nearest door or lamp, R makes a new map.

## Architecture

**The main rule: `src/sim/` holds the game rules and must never import Phaser or touch the DOM.** `src/game/` draws the simulation and collects input. This is what makes tests simple and co-op possible.

- `Simulation.step(inputs)` advances one fixed tick (60 per second). It takes a map of player id to `PlayerInput` and returns a list of `SimEvent`s.
- `PlayerInput` is plain data, so it can be sent over a network. `interact` and `switchWeapon` are true only on the tick the key was pressed.
- `GameScene` reacts to events for one-off effects (debris, shake, puddles), and reads simulation state every frame for everything that moves, interpolating between ticks.
- The simulation supports several players already. `GameScene` draws only the local one.
- Randomness in the simulation comes from seeded generators, never `Math.random()`. Map generation and npc behaviour use separate ones.
- Purely cosmetic choices (tile looks, villager outfits) are made in `src/game/` by hashing position or id with the seed.

### `src/sim/`

| File | Contents |
|---|---|
| `simulation.ts` | `Simulation`: players, movement, collision, bullets, grenades, gas, explosions, interaction. Also the input and event types |
| `world.ts` | Tile types, tile hit points, the `World` grid and its props |
| `generate.ts` | Cave generation, and the order everything is generated in |
| `layout.ts` | Where clearings, houses, ruins and lakes go |
| `structures.ts` | How a house, ruin or lake is built from tiles |
| `props.ts` | Prop types (hit points, hitboxes) and where they are placed |
| `npcs.ts` | Villager spawning and behaviour |
| `weapons.ts` | Weapon stats, explosion and gas settings |
| `sickness.ts` | Nausea and vomiting, shared by players and npcs |
| `rng.ts` | Seeded random numbers |

### `src/game/`

| File | Contents |
|---|---|
| `GameScene.ts` | The Phaser scene: input, event effects, camera, lights, water, prompts. `DEPTH` lists the drawing order |
| `CharacterView.ts` | Shared character animation: facing, walk, idle, vomiting, green tint |
| `PlayerView.ts`, `NpcView.ts` | Add the held weapon, and the health bar, hurt flash and death |
| `GrenadeView.ts`, `GasView.ts` | The thrown fish and its cloud |
| `tileset.ts` | Tile art, and choosing a tile's frame from its neighbours |
| `characterArt.ts`, `propArt.ts`, `weaponArt.ts` | The other art, much of it as rows of characters |
| `textures.ts`, `pixels.ts` | Turn the art into Phaser textures |

The on-screen text (controls, weapon, seed) is plain HTML in `index.html`.

## How the game works now

- **Map:** 96x96 tiles of 16px. Caves are generated first, then clearings are dug, then structures, then props. Most houses cluster in the clearings, around a well or campfire.
- **Tiles:** dirt, stone and brick take several hits, windows take one, and bedrock can't be broken. Doors can be opened or shot down. Water stops people but not bullets.
- **Props:** trash cans, lamps, crates, wells and campfires are solid. Bushes are not, and bullets damage them on the way through. Everything can be destroyed. One lamp in three flickers.
- **Weapons:** gun, rocket launcher (area damage) and fish grenade (bounces, breaks windows, then releases gas that makes people vomit). Ammo is unlimited. Blasts and gas ignore walls.
- **Villagers:** neutral, 5 health. They wander near home, and flee when hurt or near an explosion. They can't open doors.
- **The player has no health yet.** Gas still makes them vomit, which slows them and stops them attacking.

## Things to preserve

- **Every walkable tile must be reachable from the spawn** (treating closed doors as passable). Structures clear a one-tile path around themselves, and `wouldBlockPath` in `props.ts` rejects solid props that could close a gap. After changing generation, check this over a few thousand seeds, not only the 100 in the tests.
- **Generation order affects every map.** Adding or removing a random call changes everything generated after it for existing seeds. That's acceptable at this stage, but worth mentioning to the user.
- **`isSolid` and `blocksPlayers` are different.** `isSolid` means a wall: it stops bullets and is used for drawing edges. `blocksPlayers` also includes water. Neither includes props.
- **Side or front door?** `runsNorthSouth` in `tileset.ts` relies on `Tile.Floor` being directly outside houses, and on broken house walls becoming `Tile.WoodFloor`. A new outdoor ground tile, such as grass, would need it updated.
- **Bullets start in line with the player's centre**, not at the gun. The picture starts at the barrel and blends onto the true path, so aiming stays exact.
- Characters face where they aim, not where they walk, and walk backwards when retreating.
- `world.ts` and `props.ts` import each other. That works because neither uses the other while loading.

## Preferences the user has expressed

- Art stays pixellated and generated in code, with distinct tile types and random variety within each.
- Screen shake should be subtle. It has been reduced twice; `SCREEN_SHAKE` in `GameScene.ts` scales all of it.
- Generation should look deliberate: buildings mostly in clusters, lamps mostly near buildings, trash cans uncommon and only beside buildings or lamps. "Tends to", not strict rules.
- Windows are mostly glass, and door edges match wall edges.
- The character is meant to look slightly cross-eyed from the front. Don't "fix" it.

## Checking changes

Run the tests and the build, and also look at the result in a browser, since the tests don't cover rendering. In dev mode the Phaser game is available as `window.game`:

```js
const scene = game.scene.getScene('game');
scene.sim; // the Simulation
scene.me;  // the local player: set x and y to teleport
```

Headless Chrome driven by `puppeteer-core` (installed outside the project) has worked well for real key presses and screenshots. Vite refuses to start a second dev server for the same project, so if one is already running, use it and don't stop it.

## Plans

**Decided, for later: private two-player co-op.**
- Host-authoritative over WebRTC, using PeerJS to connect the two browsers. The host runs the simulation; the guest sends inputs and receives state.
- Both sides generate the map from the shared seed, so only changes need sending.
- Hosting on GitHub Pages would work, since the build is static and uses relative paths. Not set up. The user hasn't yet said whether a public repository is acceptable, which GitHub's free plan requires.
- Still needed: drawing more than one player, state snapshots, the guest predicting their own movement, and possibly a TURN relay for networks that block direct connections.

**Suggested, but not agreed:** player health and dying, hostile enemies, a darker world with a flashlight, grass and paths in clearings, roofs that hide interiors, loot, sound.
