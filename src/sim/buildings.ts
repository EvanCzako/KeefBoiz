import type { Rng } from './rng';
import { Tile, type World } from './world';

/** Position and size in tiles, outer walls included. */
export interface Building {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MIN_SIZE = 5;
const MAX_SIZE = 8;
const MIN_COUNT = 7;
const MAX_COUNT = 11;
const PLACEMENT_ATTEMPTS = 400;
const MIN_OPEN_FRACTION = 0.6; // how much of a site must already be cave floor
const WINDOWED_CHANCE = 0.7;
const MAX_WINDOWS = 4;

const randomInt = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));

/**
 * Adds buildings to a cave. Each gets a cleared one-tile path all the way
 * around it, so a building can never cut one part of the cave off from another.
 */
export function placeBuildings(world: World, rng: Rng, spawn: { tx: number; ty: number }): Building[] {
  const buildings: Building[] = [];
  const target = randomInt(rng, MIN_COUNT, MAX_COUNT);
  for (let i = 0; i < PLACEMENT_ATTEMPTS && buildings.length < target; i++) {
    const width = randomInt(rng, MIN_SIZE, MAX_SIZE);
    const height = randomInt(rng, MIN_SIZE, MAX_SIZE);
    // At least 2 from the map edge, so that the path never cuts into the border.
    const x = randomInt(rng, 2, world.width - width - 2);
    const y = randomInt(rng, 2, world.height - height - 2);
    const building = { x, y, width, height };
    if (!isGoodSite(world, building, buildings, spawn)) continue;
    build(world, rng, building);
    buildings.push(building);
  }
  return buildings;
}

function isGoodSite(
  world: World,
  { x, y, width, height }: Building,
  others: Building[],
  spawn: { tx: number; ty: number },
): boolean {
  // Keep the 3x3 spawn area clear.
  if (spawn.tx >= x - 2 && spawn.tx <= x + width + 1 && spawn.ty >= y - 2 && spawn.ty <= y + height + 1) {
    return false;
  }
  // Two tiles apart, so that neighbours' paths don't overlap.
  const tooClose = others.some(
    (o) => x < o.x + o.width + 2 && o.x < x + width + 2 && y < o.y + o.height + 2 && o.y < y + height + 2,
  );
  if (tooClose) return false;

  let open = 0;
  for (let ty = y - 1; ty <= y + height; ty++) {
    for (let tx = x - 1; tx <= x + width; tx++) if (!world.isSolid(tx, ty)) open++;
  }
  return open >= (width + 2) * (height + 2) * MIN_OPEN_FRACTION;
}

function build(world: World, rng: Rng, { x, y, width, height }: Building): void {
  const right = x + width - 1;
  const bottom = y + height - 1;
  const openings: [number, number][] = []; // wall tiles that could hold a door or window
  for (let ty = y - 1; ty <= bottom + 1; ty++) {
    for (let tx = x - 1; tx <= right + 1; tx++) {
      const outside = tx < x || tx > right || ty < y || ty > bottom;
      const sideWall = tx === x || tx === right;
      const endWall = ty === y || ty === bottom;
      if (outside) world.set(tx, ty, Tile.Floor);
      else if (sideWall || endWall) world.set(tx, ty, Tile.Brick);
      else world.set(tx, ty, Tile.WoodFloor);
      if (!outside && sideWall !== endWall) openings.push([tx, ty]); // not corners
    }
  }

  const takeOpening = () => openings.splice(randomInt(rng, 0, openings.length - 1), 1)[0];
  world.set(...takeOpening(), Tile.Door);
  if (rng() < WINDOWED_CHANCE) {
    const windows = randomInt(rng, 1, MAX_WINDOWS);
    for (let i = 0; i < windows; i++) world.set(...takeOpening(), Tile.Window);
  }
}
