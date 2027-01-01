import { isNight } from './daylight';
import { equipFarm } from './farms';
import { furnishHouses } from './furniture';
import { wearPaths } from './paths';
import { growPlants } from './plants';
import { digClearings, placeStructures, type Layout } from './layout';
import { isLamp, placeProps } from './props';
import { scatterWildThings } from './wild';
import { placeBarrels } from './barrels';
import { hangSconces } from './sconces';
import { createRng, type Rng } from './rng';
import { Tile, World } from './world';

export interface GeneratedMap {
  world: World;
  /** Tile coordinates, with a clear 3x3 area around them. */
  spawn: { tx: number; ty: number };
  layout: Layout;
}

const WALL_CHANCE = 0.45;
const SMOOTHING_PASSES = 5;
const MIN_CAVE_FRACTION = 0.3;
const MAX_ATTEMPTS = 20;

/** Cellular-automata caves with clearings, buildings, lakes and props in them. The same seed and size always give the same map. */
export function generateMap(seed: number, width = 96, height = 96): GeneratedMap {
  const rng = createRng(seed);

  // Occasionally the noise forms only small caves: reroll and keep the best.
  let cave: number[] = [];
  for (let i = 0; i < MAX_ATTEMPTS && cave.length < width * height * MIN_CAVE_FRACTION; i++) {
    const candidate = largestOpenRegion(blobs(rng, width, height, WALL_CHANCE), width, height);
    if (candidate.length > cave.length) cave = candidate;
  }

  // Keeping a single region guarantees that all open floor is connected.
  // Clearings are dug first, since they can break into caves that were sealed off.
  const dug = new Uint8Array(width * height);
  for (const i of cave) dug[i] = 1;
  const clearings = digClearings(rng, cave, dug, width, height);
  cave = largestOpenRegion(dug.map((isOpen) => 1 - isOpen), width, height);
  const open = new Uint8Array(width * height);
  for (const i of cave) open[i] = 1;

  const stone = blobs(rng, width, height, 0.44);
  const bedrock = blobs(rng, width, height, 0.36);
  const world = new World(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (isBorder(x, y, width, height)) world.set(x, y, Tile.Bedrock);
      else if (open[i]) world.set(x, y, Tile.Floor);
      else if (bedrock[i]) world.set(x, y, Tile.Bedrock);
      else world.set(x, y, stone[i] ? Tile.Stone : Tile.Dirt);
    }
  }

  const spawn = carveSpawn(world, cave);
  const layout = placeStructures(world, rng, spawn, clearings);
  placeProps(world, rng, spawn, layout);
  furnishHouses(world, rng, layout);
  for (const farm of layout.farms) equipFarm(world, rng, farm);
  wearPaths(world, rng, spawn, layout);
  growPlants(world, rng, spawn, layout);
  hangSconces(world, rng, layout);
  placeBarrels(world, rng, spawn, layout);
  scatterWildThings(world, rng, spawn, layout);
  // By day, lamps start switched off.
  for (const prop of world.props) if (isLamp(prop.kind)) prop.on = isNight(seed);
  return { world, spawn, layout };
}

function isBorder(x: number, y: number, width: number, height: number): boolean {
  return x === 0 || y === 0 || x === width - 1 || y === height - 1;
}

/** Random noise smoothed into organic blobs. 1 = filled; the border is always filled. */
function blobs(rng: Rng, width: number, height: number, fillChance: number): Uint8Array {
  let cells = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const filled = rng() < fillChance || isBorder(x, y, width, height);
      cells[y * width + x] = filled ? 1 : 0;
    }
  }

  for (let pass = 0; pass < SMOOTHING_PASSES; pass++) {
    const next = cells.slice();
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        let filled = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) filled += cells[(y + dy) * width + x + dx];
        }
        // Counts the cell itself, so this is a majority vote of the 3x3 block.
        next[y * width + x] = filled >= 5 ? 1 : 0;
      }
    }
    cells = next;
  }
  return cells;
}

/** Flood fill. Relies on the filled border to stay inside the grid. */
function largestOpenRegion(cells: Uint8Array, width: number, height: number): number[] {
  const seen = new Uint8Array(width * height);
  let best: number[] = [];
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] || seen[start]) continue;
    const region = [start];
    seen[start] = 1;
    for (let head = 0; head < region.length; head++) {
      const i = region[head];
      for (const n of [i - 1, i + 1, i - width, i + width]) {
        if (!cells[n] && !seen[n]) {
          seen[n] = 1;
          region.push(n);
        }
      }
    }
    if (region.length > best.length) best = region;
  }
  return best;
}

/** Picks the cave tile nearest the map centre and clears the tiles around it. */
function carveSpawn(world: World, cave: number[]): { tx: number; ty: number } {
  const cx = Math.floor(world.width / 2);
  const cy = Math.floor(world.height / 2);
  let spawn = { tx: cx, ty: cy };
  let bestDistance = Infinity;
  for (const i of cave) {
    const tx = i % world.width;
    const ty = Math.floor(i / world.width);
    const distance = (tx - cx) ** 2 + (ty - cy) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      spawn = { tx, ty };
    }
  }
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = spawn.tx + dx;
      const y = spawn.ty + dy;
      if (!isBorder(x, y, world.width, world.height)) world.set(x, y, Tile.Floor);
    }
  }
  return spawn;
}
