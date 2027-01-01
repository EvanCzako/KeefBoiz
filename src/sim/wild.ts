import { isClearGround } from './ground';
import type { Layout } from './layout';
import { facingStep, PROP_TYPES, type Facing, type PropKind } from './props';
import { randomInt, type Rng } from './rng';
import type { Point } from './structures';
import { isOutdoors, Tile, type World } from './world';

// Outhouses by some houses, benches among the trees, and natural odds and ends
// everywhere else. Placed last of all, so that changing them leaves the rest of
// an existing seed's map alone.

const OUTHOUSE_CHANCE = 0.25; // per house
const OUTHOUSE_DISTANCE = [2, 4] as const; // tiles from the house
const OUTHOUSE_COVERS = 2; // how far up the screen one reaches, in tiles
const BENCHES = [3, 6] as const;
const BENCH_SPACING = 9; // tiles
const BENCH_TREES = 2; // at least, within NEAR_BENCH tiles
const NEAR_BENCH = 5;
const BENCH_VIEW = 3; // how close a path or water has to be for a bench to be by it, tiles
const BENCH_SIDEWAYS_CHANCE = 0.45; // facing left or right
const BENCH_TURNED_CHANCE = 0.3; // facing up the screen, out of the rest
const BOULDERS = [9, 15] as const;
const STUMPS = [5, 9] as const;
const LOGS = [4, 7] as const;
const NEAR_TREE = 4; // tiles, for stumps and logs
const MUSHROOM_CLUMPS = [7, 11] as const;
const CLUMP_SIZE = [2, 4] as const;
const REEDS_CHANCE = 0.3; // per tile of water at the shore
const LILY_CHANCE = 0.16; // per tile of open water
const SPAWN_CLEARANCE = 2; // tiles

export function scatterWildThings(world: World, rng: Rng, spawn: Point, layout: Layout): void {
  const isNearSpawn = (tx: number, ty: number) => Math.max(Math.abs(tx - spawn.tx), Math.abs(ty - spawn.ty)) < SPAWN_CLEARANCE;
  const keptClear = new Set<number>(); // in front of benches
  const fits = (tx: number, ty: number) =>
    !isNearSpawn(tx, ty) && !keptClear.has(ty * world.width + tx) && isClearGround(world, tx, ty);

  for (const { x, y, width, height } of layout.buildings) {
    if (rng() >= OUTHOUSE_CHANCE) continue;
    const reach = OUTHOUSE_DISTANCE[1];
    for (let tries = 0; tries < 40; tries++) {
      const tx = randomInt(rng, x - reach, x + width - 1 + reach);
      const ty = randomInt(rng, y - reach, y + height - 1 + reach);
      const distance = Math.max(x - tx, tx - (x + width - 1), y - ty, ty - (y + height - 1));
      if (distance < OUTHOUSE_DISTANCE[0] || !fits(tx, ty)) continue;
      if (!isOutdoors(world.get(tx, ty + 1)) || world.propAt(tx, ty + 1)) continue; // the way in
      if (wouldHide(world, tx, ty)) continue;
      world.addProp('outhouse', tx, ty);
      break;
    }
  }

  for (const { tx, ty } of addBenches(world, rng, fits)) keptClear.add(ty * world.width + tx);

  const ground: Point[] = [];
  const shore: Point[] = [];
  const openWater: Point[] = [];
  for (let ty = 1; ty < world.height - 1; ty++) {
    for (let tx = 1; tx < world.width - 1; tx++) {
      const tile = world.get(tx, ty);
      if (tile === Tile.Floor || tile === Tile.Grass) ground.push({ tx, ty });
      if (tile !== Tile.Water || touches(world, tx, ty, (other) => other === Tile.Pier)) continue;
      (touches(world, tx, ty, (other) => other !== Tile.Water) ? shore : openWater).push({ tx, ty });
    }
  }
  for (const { tx, ty } of shore) if (rng() < REEDS_CHANCE) world.addProp('reeds', tx, ty);
  for (const { tx, ty } of openWater) if (rng() < LILY_CHANCE) world.addProp('lilyPad', tx, ty);

  /** Tries random spots until there are enough, or it runs out of patience. */
  const scatter = (kind: PropKind, range: readonly [number, number], spots: Point[], also: (spot: Point) => boolean) => {
    const wanted = randomInt(rng, ...range);
    for (let placed = 0, tries = 0; placed < wanted && tries < wanted * 40 && spots.length > 0; tries++) {
      const spot = spots[randomInt(rng, 0, spots.length - 1)];
      if (!fits(spot.tx, spot.ty) || !also(spot)) continue;
      world.addProp(kind, spot.tx, spot.ty);
      placed++;
    }
  };
  const trees = [...world.props].filter(({ kind }) => kind === 'tree' || kind === 'deadTree');
  const isNearTree = ({ tx, ty }: Point) => trees.some((tree) => Math.hypot(tree.tx - tx, tree.ty - ty) <= NEAR_TREE);
  scatter('boulder', BOULDERS, ground, ({ tx, ty }) => world.get(tx, ty) === Tile.Floor);
  scatter('stump', STUMPS, ground, isNearTree);
  scatter('log', LOGS, ground, isNearTree);

  // Mushrooms like the foot of a rock, and rotting wood.
  const damp = ground.filter(({ tx, ty }) => {
    if (touches(world, tx, ty, (tile) => tile === Tile.Dirt || tile === Tile.Stone)) return true;
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const kind = world.propAt(tx + dx, ty + dy)?.kind;
      return kind === 'log' || kind === 'stump';
    });
  });
  for (let clumps = randomInt(rng, ...MUSHROOM_CLUMPS), tries = 0; clumps > 0 && tries < 200 && damp.length > 0; tries++) {
    const { tx, ty } = damp[randomInt(rng, 0, damp.length - 1)];
    if (!fits(tx, ty)) continue;
    world.addProp('mushroom', tx, ty);
    clumps--;
    let more = randomInt(rng, ...CLUMP_SIZE) - 1;
    for (let i = 0; i < 8 && more > 0; i++) {
      const [x, y] = [tx + randomInt(rng, -1, 1), ty + randomInt(rng, -1, 1)];
      if (!fits(x, y)) continue;
      world.addProp('mushroom', x, y);
      more--;
    }
  }
}

/** On grass with trees around, by a path or water if there's anywhere like that. Returns the tiles in front of them. */
function addBenches(world: World, rng: Rng, fits: (tx: number, ty: number) => boolean): Point[] {
  const trees = [...world.props].filter(({ kind }) => kind === 'tree');
  const isOpen = (tx: number, ty: number) => {
    const prop = world.propAt(tx, ty);
    return isOutdoors(world.get(tx, ty)) && !(prop && PROP_TYPES[prop.kind].solid);
  };
  const hasView = ({ tx, ty }: Point) => {
    for (let y = ty - BENCH_VIEW; y <= ty + BENCH_VIEW; y++) {
      for (let x = tx - BENCH_VIEW; x <= tx + 1 + BENCH_VIEW; x++) {
        const tile = world.get(x, y);
        if (tile === Tile.Path || tile === Tile.Water || tile === Tile.Sidewalk) return true;
      }
    }
    return false;
  };
  const spots: Point[] = [];
  for (let ty = 1; ty < world.height - 1; ty++) {
    for (let tx = 1; tx < world.width - 1; tx++) {
      if (world.get(tx, ty) !== Tile.Grass) continue;
      if (trees.filter((tree) => Math.hypot(tree.tx - tx, tree.ty - ty) <= NEAR_BENCH).length >= BENCH_TREES) spots.push({ tx, ty });
    }
  }
  const scenic = spots.filter(hasView);
  const placed: Point[] = [];
  const fronts: Point[] = [];
  const wanted = randomInt(rng, ...BENCHES);
  for (const choices of [scenic, spots]) {
    for (let tries = 0; placed.length < wanted && tries < 80 && choices.length > 0; tries++) {
      const first = choices[randomInt(rng, 0, choices.length - 1)];
      const facing = pickFacing(rng);
      const { dx, dy } = facingStep(facing);
      const isSideways = dx !== 0;
      const second = isSideways ? { tx: first.tx, ty: first.ty + 1 } : { tx: first.tx + 1, ty: first.ty };
      const front = [first, second].map(({ tx, ty }) => ({ tx: tx + dx, ty: ty + dy }));
      if (placed.some((other) => Math.hypot(other.tx - first.tx, other.ty - first.ty) < BENCH_SPACING)) continue;
      if (world.get(second.tx, second.ty) !== Tile.Grass || !front.every(({ tx, ty }) => isOpen(tx, ty))) continue;
      if (!fits(first.tx, first.ty)) continue;
      const half = world.addProp(isSideways ? 'benchTop' : 'benchLeft', first.tx, first.ty, { facing });
      if (!fits(second.tx, second.ty)) {
        world.removeProp(half);
        continue;
      }
      world.addProp(isSideways ? 'benchBottom' : 'benchRight', second.tx, second.ty, { facing });
      placed.push(first);
      fronts.push(...front);
    }
  }
  return fronts;
}

function pickFacing(rng: Rng): Facing {
  if (rng() < BENCH_SIDEWAYS_CHANCE) return rng() < 0.5 ? 'left' : 'right';
  return rng() < BENCH_TURNED_CHANCE ? 'up' : 'down';
}

function touches(world: World, tx: number, ty: number, test: (tile: Tile) => boolean): boolean {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => test(world.get(tx + dx, ty + dy)));
}

/** Whether an outhouse here would stand in front of a building or another prop. */
function wouldHide(world: World, tx: number, ty: number): boolean {
  for (let y = ty - OUTHOUSE_COVERS; y < ty; y++) if (world.propAt(tx, y) || world.isBuilding(tx, y)) return true;
  return false;
}
