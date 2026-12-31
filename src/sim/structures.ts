import { MIN_DIVIDED_SIDE, planRooms, type FloorPlan } from './rooms';
import { randomInt, type Rng } from './rng';
import { MAX_HP, Tile, type World } from './world';

// Things built out of tiles. All of them clear a one-tile path right around
// themselves, so none can ever cut one part of the cave off from another.

/** Position and size in tiles. For buildings this includes the outer walls. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  tx: number;
  ty: number;
}

/** What a building's walls are made of, and the windows that go with them. */
const BRICK = { wall: Tile.Brick, window: Tile.Window };
const WOOD = { wall: Tile.WoodWall, window: Tile.WoodWindow };
const WOOD_CHANCE = 0.5;
const pickMaterial = (rng: Rng) => (rng() < WOOD_CHANCE ? WOOD : BRICK);

const WINDOWED_CHANCE = 0.7;
const MAX_WINDOWS = 4;
const MAX_LARGE_WINDOWS = 7;
const RUIN_WALL_CHANCE = 0.6;
const RUIN_MAX_DAMAGE = 0.6; // as a fraction of a wall's hit points
const PIER_CHANCE = 0.6;

const DOOR_CHOICES = 5; // spots compared when picking which is nearest to `facing`

/** Removes and returns a random item. */
const takeFrom = <T>(rng: Rng, items: T[]): T => items.splice(randomInt(rng, 0, items.length - 1), 1)[0];

/** Floors a site and its surrounding path, and calls `onWall` for each wall position, including those between rooms. */
function clearSite(
  world: World,
  { x, y, width, height }: Rect,
  { isDivider }: FloorPlan,
  interior: () => Tile,
  onWall: (tx: number, ty: number) => void,
): void {
  const right = x + width - 1;
  const bottom = y + height - 1;
  for (let ty = y - 1; ty <= bottom + 1; ty++) {
    for (let tx = x - 1; tx <= right + 1; tx++) {
      const outside = tx < x || tx > right || ty < y || ty > bottom;
      const outerWall = tx === x || tx === right || ty === y || ty === bottom;
      if (outside) world.set(tx, ty, Tile.Floor);
      else if (outerWall || isDivider(tx, ty)) onWall(tx, ty);
      else world.set(tx, ty, interior());
    }
  }
}

/** The outer walls that could hold a door or window, and whether each is on the main room. Leaves out corners and wherever a dividing wall joins. */
function findOpenings({ x, y, width, height }: Rect, { isDivider, isMain }: FloorPlan): (Point & { main: boolean })[] {
  const openings: (Point & { main: boolean })[] = [];
  const add = (tx: number, ty: number, insideX: number, insideY: number) => {
    if (!isDivider(insideX, insideY)) openings.push({ tx, ty, main: isMain(insideX, insideY) });
  };
  for (let tx = x + 1; tx < x + width - 1; tx++) {
    add(tx, y, tx, y + 1);
    add(tx, y + height - 1, tx, y + height - 2);
  }
  for (let ty = y + 1; ty < y + height - 1; ty++) {
    add(x, ty, x + 1, ty);
    add(x + width - 1, ty, x + width - 2, ty);
  }
  return openings;
}

/** `facing` is somewhere the door should tend to face, such as the middle of a village. */
export function buildHouse(world: World, rng: Rng, site: Rect, facing?: Point): void {
  world.buildings.push(site);
  const { wall, window } = pickMaterial(rng);
  const plan = planRooms(rng, site);
  world.rooms.push(...plan.rooms);
  clearSite(world, site, plan, () => Tile.WoodFloor, (tx, ty) => world.set(tx, ty, wall));
  for (const spots of plan.doorSpots) {
    const { tx, ty } = takeFrom(rng, spots);
    world.set(tx, ty, Tile.InnerDoor);
  }

  // The front door always leads to the main room.
  const openings = findOpenings(site, plan);
  const doorSpots = openings.filter((opening) => opening.main);
  const choices = [takeFrom(rng, doorSpots)];
  if (facing) while (choices.length < DOOR_CHOICES && doorSpots.length > 0) choices.push(takeFrom(rng, doorSpots));
  const distance = ({ tx, ty }: Point) => (facing ? Math.hypot(tx - facing.tx, ty - facing.ty) : 0);
  const door = choices.reduce((best, other) => (distance(other) < distance(best) ? other : best));
  world.set(door.tx, door.ty, Tile.Door);
  openings.splice(openings.indexOf(door), 1);

  if (rng() < WINDOWED_CHANCE) {
    const isLarge = Math.max(site.width, site.height) >= MIN_DIVIDED_SIDE;
    const windows = randomInt(rng, 1, isLarge ? MAX_LARGE_WINDOWS : MAX_WINDOWS);
    for (let i = 0; i < windows; i++) {
      const { tx, ty } = takeFrom(rng, openings);
      world.set(tx, ty, window);
    }
  }
}

/** A house that has mostly fallen down. */
export function buildRuin(world: World, rng: Rng, site: Rect): void {
  world.buildings.push(site);
  const { wall } = pickMaterial(rng);
  const plan = planRooms(rng, site);
  world.rooms.push(...plan.rooms);
  const rubble = () => (rng() < 0.55 ? Tile.WoodFloor : Tile.Floor);
  clearSite(world, site, plan, rubble, (tx, ty) => {
    if (rng() < RUIN_WALL_CHANCE) {
      world.set(tx, ty, wall);
      world.damage(tx, ty, randomInt(rng, 0, Math.floor(MAX_HP[wall] * RUIN_MAX_DAMAGE)));
    } else {
      world.set(tx, ty, rubble());
    }
  });
  // However the walls fell, there is always a way into each room.
  const entrance = takeFrom(rng, findOpenings(site, plan).filter((opening) => opening.main));
  for (const { tx, ty } of [entrance, ...plan.doorSpots.map((spots) => takeFrom(rng, spots))]) {
    world.set(tx, ty, Tile.Floor);
  }
}

/** An uneven oval of water filling the site, sometimes with a pier. */
export function digLake(world: World, rng: Rng, { x, y, width, height }: Rect): void {
  const isWater = wobblyOval(rng, x + width / 2, y + height / 2, width / 2, height / 2);
  for (let ty = y; ty < y + height; ty++) {
    for (let tx = x; tx < x + width; tx++) if (isWater(tx, ty)) world.set(tx, ty, Tile.Water);
  }
  for (let ty = y - 1; ty <= y + height; ty++) {
    for (let tx = x - 1; tx <= x + width; tx++) {
      if (world.get(tx, ty) !== Tile.Water && touchesWater(world, tx, ty)) world.set(tx, ty, Tile.Floor);
    }
  }

  if (rng() >= PIER_CHANCE) return;
  // Walk in from the top or bottom shore, laying planks once over the water.
  const down = rng() < 0.5;
  const tx = x + randomInt(rng, Math.floor(width / 3), Math.floor((width * 2) / 3));
  let length = randomInt(rng, 2, Math.max(2, height - 3));
  for (let i = 0; i < height && length > 0; i++) {
    const ty = down ? y + i : y + height - 1 - i;
    if (world.get(tx, ty) !== Tile.Water) continue;
    world.set(tx, ty, Tile.Pier);
    length--;
  }
}

function touchesWater(world: World, tx: number, ty: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) if (world.get(tx + dx, ty + dy) === Tile.Water) return true;
  }
  return false;
}

/** Tests whether tiles are inside a random rounded shape, which never exceeds the given radii. */
export function wobblyOval(
  rng: Rng,
  centreX: number,
  centreY: number,
  radiusX: number,
  radiusY: number,
): (tx: number, ty: number) => boolean {
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  return (tx, ty) => {
    const dx = (tx + 0.5 - centreX) / radiusX;
    const dy = (ty + 0.5 - centreY) / radiusY;
    const angle = Math.atan2(dy, dx);
    const reach = 0.86 + 0.09 * Math.sin(2 * angle + phaseA) + 0.05 * Math.sin(3 * angle + phaseB);
    return Math.hypot(dx, dy) <= reach;
  };
}
