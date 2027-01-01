import { randomInt, type Rng } from './rng';
import { buildFarm, moveFarm, planFarm, type ServerFarm } from './farms';
import { buildRow, moveRow, planRow, type Row } from './rows';
import { buildHouse, digLake, wobblyOval, type Point, type Rect } from './structures';
import { Tile, type World } from './world';

// Decides where structures go. Most belong to a clearing: an open area dug into
// the cave, with houses gathered around its centre. A few stand on their own.

export interface Clearing extends Point {
  radius: number;
}

export interface Layout {
  clearings: Clearing[];
  buildings: Rect[];
  lakes: Rect[];
  /** Houses lined up along a sidewalk. They're in `buildings` too. */
  rows: Row[];
  /** One on every map. Their buildings aren't in `buildings`, which are all houses. */
  farms: ServerFarm[];
}

const CLEARINGS = [2, 3] as const;
const CLEARING_RADIUS = [12, 16] as const;
const CLEARING_SPACING = 30; // between centres, in tiles
const HOUSES_PER_CLEARING = [3, 5] as const;
const LAKE_CHANCE = 0.65; // per clearing; the first always has one

// Rows of houses along a sidewalk
const ROW_CHANCE = 0.9;
const SECOND_ROW_CHANCE = 0.4; // given a first
const ROW_TRIES = 400;
const ROW_OPEN_FRACTION = 0.45; // they're big, so they can dig further into the rock

// The server farm. Every map has one, so it digs as far into the rock as it has to.
const FARM_ATTEMPTS = [
  { openFraction: 0.45, small: false },
  { openFraction: 0.3, small: false },
  { openFraction: 0.3, small: true },
  { openFraction: 0.05, small: true },
];
const FARM_TRIES = 250; // for each of those

// Out in the rest of the cave
const STRAY_HOUSES = [1, 3] as const;
const STRAY_LAKES = [0, 2] as const;

const HOUSE_SIZE = [5, 8] as const;
const LARGE_CHANCE = 0.4; // if there's space
const LARGE_LENGTH = [9, 13] as const; // of the longer side
const LARGE_DEPTH = [6, 10] as const; // of the shorter side
const LAKE_WIDTH = [7, 12] as const;
const LAKE_HEIGHT = [6, 9] as const;
const MIN_OPEN_FRACTION = 0.6; // how much of a site must already be cave floor

/** Picks spots in the cave for clearings, and marks their tiles as open. */
export function digClearings(rng: Rng, cave: number[], open: Uint8Array, width: number, height: number): Clearing[] {
  const clearings: Clearing[] = [];
  const target = randomInt(rng, ...CLEARINGS);
  const margin = CLEARING_RADIUS[0];
  for (let tries = 0; clearings.length < target && tries < 500; tries++) {
    const i = cave[randomInt(rng, 0, cave.length - 1)];
    const tx = i % width;
    const ty = Math.floor(i / width);
    if (tx < margin || ty < margin || tx >= width - margin || ty >= height - margin) continue;
    if (clearings.some((c) => Math.hypot(c.tx - tx, c.ty - ty) < CLEARING_SPACING)) continue;

    const radius = randomInt(rng, ...CLEARING_RADIUS);
    clearings.push({ tx, ty, radius });
    const inside = wobblyOval(rng, tx + 0.5, ty + 0.5, radius, radius);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) if (inside(x, y)) open[y * width + x] = 1;
    }
  }
  return clearings;
}

export function placeStructures(world: World, rng: Rng, spawn: Point, clearings: Clearing[]): Layout {
  const layout: Layout = { clearings, buildings: [], lakes: [], rows: [], farms: [] };
  // Leave the middle of each clearing free for a well or campfire.
  const taken: Rect[] = clearings.map(({ tx, ty }) => ({ x: tx, y: ty, width: 1, height: 1 }));

  /** Finds a free site, within a clearing if given one, and records it as taken. */
  const findSite = (size: () => [number, number], near?: Clearing): Rect | null => {
    for (let tries = 0; tries < 120; tries++) {
      const [width, height] = size();
      let x = randomInt(rng, 2, world.width - width - 2);
      let y = randomInt(rng, 2, world.height - height - 2);
      if (near) {
        const angle = rng() * Math.PI * 2;
        const distance = Math.sqrt(rng()) * near.radius * 0.85;
        x = Math.round(near.tx + Math.cos(angle) * distance - width / 2);
        y = Math.round(near.ty + Math.sin(angle) * distance - height / 2);
      }
      const site = { x, y, width, height };
      if (!isGoodSite(world, site, taken, spawn)) continue;
      taken.push(site);
      return site;
    }
    return null;
  };

  const houseSize = (): [number, number] => [randomInt(rng, ...HOUSE_SIZE), randomInt(rng, ...HOUSE_SIZE)];
  const lakeSize = (): [number, number] => [randomInt(rng, ...LAKE_WIDTH), randomInt(rng, ...LAKE_HEIGHT)];

  const largeSize = (): [number, number] => {
    const length = randomInt(rng, ...LARGE_LENGTH);
    const depth = Math.min(length, randomInt(rng, ...LARGE_DEPTH));
    return rng() < 0.5 ? [length, depth] : [depth, length];
  };
  const findBuildingSite = (near?: Clearing) =>
    (rng() < LARGE_CHANCE ? findSite(largeSize, near) : null) ?? findSite(houseSize, near);

  const addHouse = (near?: Clearing) => {
    const site = findBuildingSite(near);
    if (!site) return;
    buildHouse(world, rng, site, { facing: near });
    layout.buildings.push(site);
  };
  const addLake = (near?: Clearing) => {
    const site = findSite(lakeSize, near);
    if (!site) return;
    digLake(world, rng, site);
    layout.lakes.push(site);
  };

  const addRow = () => {
    for (let tries = 0; tries < ROW_TRIES; tries++) {
      const plan = planRow(rng, tries > ROW_TRIES / 3);
      const { width, height } = plan;
      const site = {
        x: randomInt(rng, 2, Math.max(2, world.width - width - 2)),
        y: randomInt(rng, 2, Math.max(2, world.height - height - 2)),
        width,
        height,
      };
      if (!isGoodSite(world, site, taken, spawn, ROW_OPEN_FRACTION)) continue;
      const row = moveRow(plan, site.x, site.y);
      buildRow(world, rng, row);
      // Not the whole site, as others can go in the corners that it leaves.
      taken.push(...row.houses, row.sidewalk);
      layout.buildings.push(...row.houses);
      layout.rows.push(row);
      return;
    }
  };

  const addFarm = () => {
    for (const { openFraction, small } of FARM_ATTEMPTS) {
      for (let tries = 0; tries < FARM_TRIES; tries++) {
        const plan = planFarm(rng, small);
        const { width, height } = plan.compound;
        const farm = moveFarm(plan, randomInt(rng, 2, world.width - width - 2), randomInt(rng, 2, world.height - height - 2));
        if (!isGoodSite(world, farm.compound, taken, spawn, openFraction)) continue;
        buildFarm(world, rng, farm);
        taken.push(farm.compound);
        layout.farms.push(farm);
        return;
      }
    }
  };

  const repeat = (range: readonly [number, number], add: () => void) => {
    for (let i = randomInt(rng, ...range); i > 0; i--) add();
  };

  clearings.forEach((clearing, i) => {
    // Lakes are the biggest, so they get first pick of the space.
    if (i === 0 || rng() < LAKE_CHANCE) addLake(clearing);
    repeat(HOUSES_PER_CLEARING, () => addHouse(clearing));
  });
  addFarm();
  if (rng() < ROW_CHANCE) {
    addRow();
    if (rng() < SECOND_ROW_CHANCE) addRow();
  }
  repeat(STRAY_HOUSES, () => addHouse());
  repeat(STRAY_LAKES, () => addLake());
  return layout;
}

function isGoodSite(world: World, site: Rect, taken: Rect[], spawn: Point, openFraction = MIN_OPEN_FRACTION): boolean {
  const { x, y, width, height } = site;
  // At least 2 from the map edge, so that the path never cuts into the border.
  if (x < 2 || y < 2 || x + width > world.width - 2 || y + height > world.height - 2) return false;
  // Keep the 3x3 spawn area clear.
  if (spawn.tx >= x - 2 && spawn.tx <= x + width + 1 && spawn.ty >= y - 2 && spawn.ty <= y + height + 1) {
    return false;
  }
  // Two tiles apart, so that neighbours' paths don't overlap.
  const tooClose = taken.some(
    (o) => x < o.x + o.width + 2 && o.x < x + width + 2 && y < o.y + o.height + 2 && o.y < y + height + 2,
  );
  if (tooClose) return false;

  let open = 0;
  for (let ty = y - 1; ty <= y + height; ty++) {
    for (let tx = x - 1; tx <= x + width; tx++) if (world.get(tx, ty) === Tile.Floor) open++;
  }
  return open >= (width + 2) * (height + 2) * openFraction;
}
