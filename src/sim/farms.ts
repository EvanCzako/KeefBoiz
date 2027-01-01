import { PROP_TYPES, isBesideDoor, wouldBlockPath, type Facing, type PropKind } from './props';
import { randomInt, type Rng } from './rng';
import { buildHouse, STEEL, type Point, type Rect } from './structures';
import { contains, Tile, type World } from './world';

// Server farms: one steel building per map, full of computers, in a paved yard
// with a barbed-wire fence around it. The way in is a gap in the fence.

const BUILDING_LENGTH = [10, 15] as const; // of the longer side, in tiles
const BUILDING_DEPTH = [8, 11] as const;
const SMALL_LENGTH = [8, 10] as const; // for when there's less space
const SMALL_DEPTH = [7, 8] as const;
const MARGIN = [3, 4] as const; // from the building to the fence, counting the fence itself
const GATE_WIDTH = 2;

const ENTRANCE_REACH = 2; // kept clear inside the front door
const AISLES = [2, 3] as const; // tiles from one row of racks to the next
const RACK_GAP_CHANCE = 0.08;
const MAINFRAME_CHANCE = 0.14; // in place of a rack
/** More go in wherever there's room if the rows come out shorter than this. */
const MIN_RACKS = 10;
const MIN_COMPUTERS = 3;
const ARRANGEMENTS_TRIED = 12; // to get that many of each in
const SECOND_CONTROL_ROOM_CHANCE = 0.4; // otherwise a second side room has racks
const OPERATOR_CHAIR_CHANCE = 0.8;
const COOLING_UNITS = [2, 5] as const;
const DISH_CHANCE = 0.75;
const YARD_LAMPS = 2;
const YARD_LAMP_SPACING = 8;

export interface ServerFarm {
  building: Rect;
  /** Everything up to and including the fence. */
  compound: Rect;
  /** The gap in the fence. */
  gate: Point[];
}

/** A farm's shape, relative to the top left corner of its compound. */
export function planFarm(rng: Rng, small: boolean): ServerFarm {
  const length = small ? randomInt(rng, ...SMALL_LENGTH) : randomInt(rng, ...BUILDING_LENGTH);
  const depth = small ? randomInt(rng, ...SMALL_DEPTH) : randomInt(rng, ...BUILDING_DEPTH);
  const margin = () => (small ? MARGIN[0] : randomInt(rng, ...MARGIN));
  const [width, height] = rng() < 0.6 ? [length, depth] : [depth, length];
  const [left, top, right, bottom] = [margin(), margin(), margin(), margin()];
  const compound = { x: 0, y: 0, width: left + width + right, height: top + height + bottom };

  const side = randomInt(rng, 0, 3);
  const isAcross = side < 2; // in the top or bottom of the fence
  const far = side % 2 === 1;
  const along = randomInt(rng, 3, (isAcross ? compound.width : compound.height) - 3 - GATE_WIDTH);
  const gate = Array.from({ length: GATE_WIDTH }, (_, i) =>
    isAcross
      ? { tx: along + i, ty: far ? compound.height - 1 : 0 }
      : { tx: far ? compound.width - 1 : 0, ty: along + i },
  );
  return { building: { x: left, y: top, width, height }, compound, gate };
}

/** The same farm, with the top left corner of its compound here. */
export function moveFarm({ building, compound, gate }: ServerFarm, x: number, y: number): ServerFarm {
  const move = (rect: Rect): Rect => ({ ...rect, x: rect.x + x, y: rect.y + y });
  return { building: move(building), compound: move(compound), gate: gate.map(({ tx, ty }) => ({ tx: tx + x, ty: ty + y })) };
}

/** Puts up the building, paves the yard and fences it in. */
export function buildFarm(world: World, rng: Rng, { building, compound, gate }: ServerFarm): void {
  buildHouse(world, rng, building, { facing: gate[0], material: STEEL });
  const { x, y, width, height } = compound;
  const [right, bottom] = [x + width - 1, y + height - 1];
  for (let ty = y - 1; ty <= bottom + 1; ty++) {
    for (let tx = x - 1; tx <= right + 1; tx++) {
      if (!contains(compound, tx, ty)) world.set(tx, ty, Tile.Floor);
      else if (!contains(building, tx, ty)) world.set(tx, ty, Tile.Sidewalk);
    }
  }
  for (let ty = y; ty <= bottom; ty++) {
    for (let tx = x; tx <= right; tx++) {
      const onSide = tx === x || tx === right;
      const onEnd = ty === y || ty === bottom;
      if ((!onSide && !onEnd) || gate.some((gap) => gap.tx === tx && gap.ty === ty)) continue;
      world.addProp(onSide && onEnd ? 'fenceCorner' : onSide ? 'fenceDown' : 'fenceAcross', tx, ty);
    }
  }
}

/** Fills the building with equipment, and puts a few things in the yard. */
export function equipFarm(world: World, rng: Rng, farm: ServerFarm): void {
  const { building } = farm;
  const count = (kinds: PropKind[]) =>
    floorOf(world, building).filter(({ tx, ty }) => kinds.includes(world.propAt(tx, ty)?.kind ?? 'tree')).length;
  for (let tries = 1; tries <= ARRANGEMENTS_TRIED; tries++) {
    equipBuilding(world, rng, building);
    if (tries === ARRANGEMENTS_TRIED || (count(['serverRack', 'mainframe']) >= MIN_RACKS && count(['computer']) >= MIN_COMPUTERS)) break;
    for (const { tx, ty } of floorOf(world, building)) {
      const prop = world.propAt(tx, ty);
      if (prop) world.removeProp(prop);
    }
  }
  equipYard(world, rng, farm);
}

function equipBuilding(world: World, rng: Rng, building: Rect): void {
  const sideRooms = world.rooms.filter((room) => contains(building, room.x, room.y));
  sideRooms.forEach((room, i) => {
    const isControlRoom = i === 0 || rng() < SECOND_CONTROL_ROOM_CHANCE;
    equipRoom(world, rng, building, room, isControlRoom ? 'control' : 'servers');
  });
  equipRoom(world, rng, building, undefined, sideRooms.length > 0 ? 'servers' : 'both');
  topUp(world, rng, building, 'computer', MIN_COMPUTERS);
  topUp(world, rng, building, 'serverRack', MIN_RACKS);
}

/** Whether equipment can go here without getting in the way. */
const hasRoom = (world: World, tx: number, ty: number) =>
  world.get(tx, ty) === Tile.WoodFloor &&
  !world.propAt(tx, ty) &&
  !isBesideDoor(world, tx, ty) &&
  !isInEntrance(world, tx, ty) &&
  !wouldBlockPath(world, tx, ty);

/** Adds more of something against the walls and its own kind, until there's enough or no room. */
function topUp(world: World, rng: Rng, building: Rect, kind: PropKind, minimum: number): void {
  const floor = floorOf(world, building);
  let count = floor.filter(({ tx, ty }) => world.propAt(tx, ty)?.kind === kind).length;
  while (count < minimum && floor.length > 0) {
    const { tx, ty } = floor.splice(randomInt(rng, 0, floor.length - 1), 1)[0];
    const isBacked = world.isSolid(tx, ty - 1) || [-1, 1].some((dx) => world.propAt(tx + dx, ty)?.kind === kind);
    if (!isBacked || !hasRoom(world, tx, ty)) continue;
    world.addProp(kind, tx, ty);
    count++;
  }
}

function floorOf(world: World, { x, y, width, height }: Rect): Point[] {
  const floor: Point[] = [];
  for (let ty = y + 1; ty < y + height - 1; ty++) {
    for (let tx = x + 1; tx < x + width - 1; tx++) if (world.get(tx, ty) === Tile.WoodFloor) floor.push({ tx, ty });
  }
  return floor;
}

/** One of the side rooms, or the main room if none is given. */
function equipRoom(world: World, rng: Rng, building: Rect, room: Rect | undefined, purpose: 'servers' | 'control' | 'both'): void {
  const floor = floorOf(world, building).filter(({ tx, ty }) => world.roomAt(tx, ty) === room);
  const top = Math.min(...floor.map(({ ty }) => ty));
  const bottom = Math.max(...floor.map(({ ty }) => ty));
  const rowAt = (y: number) => {
    const row = floor.filter(({ ty }) => ty === y);
    return rng() < 0.5 ? row : row.reverse(); // whichever end fills up first
  };

  const place = (kind: PropKind, tx: number, ty: number, facing: Facing = 'down'): boolean => {
    if (!hasRoom(world, tx, ty)) return false;
    world.addProp(kind, tx, ty, { facing });
    return true;
  };

  /** Desks side by side, each with a seat in front. */
  const addDesks = (y: number) => {
    const row = rowAt(y);
    for (const { tx, ty } of row) {
      if (world.get(tx, ty + 1) !== Tile.WoodFloor || !place('computer', tx, ty)) continue;
      if (rng() < OPERATOR_CHAIR_CHANCE) place('chair', tx, ty + 1, 'up');
    }
  };
  const addRacks = (y: number) => {
    for (const { tx, ty } of rowAt(y)) {
      if (rng() < RACK_GAP_CHANCE) continue;
      place(rng() < MAINFRAME_CHANCE ? 'mainframe' : 'serverRack', tx, ty);
    }
  };

  if (purpose === 'control') {
    for (let y = top; y < bottom; y += 3) addDesks(y);
    return;
  }
  // Rows from the back wall forwards, always with an aisle in front.
  const period = randomInt(rng, ...AISLES);
  const rows: number[] = [];
  for (let y = top; y < bottom; y += period) rows.push(y);
  const desks = purpose === 'both' ? rows[randomInt(rng, 0, rows.length - 1)] : undefined;
  if (desks !== undefined) addDesks(desks);
  for (const y of rows) if (y !== desks) addRacks(y);
}

/** Whether this is just inside the front door, including either side of it. */
function isInEntrance(world: World, tx: number, ty: number): boolean {
  for (let y = ty - ENTRANCE_REACH; y <= ty + ENTRANCE_REACH; y++) {
    for (let x = tx - ENTRANCE_REACH; x <= tx + ENTRANCE_REACH; x++) {
      if (world.get(x, y) === Tile.SteelDoor && Math.hypot(x - tx, y - ty) <= ENTRANCE_REACH) return true;
    }
  }
  return false;
}

function equipYard(world: World, rng: Rng, { building, compound, gate }: ServerFarm): void {
  const yard: Point[] = [];
  for (let ty = compound.y + 1; ty < compound.y + compound.height - 1; ty++) {
    for (let tx = compound.x + 1; tx < compound.x + compound.width - 1; tx++) {
      if (!contains(building, tx, ty)) yard.push({ tx, ty });
    }
  }
  const isBesideBuilding = ({ tx, ty }: Point) =>
    [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => contains(building, tx + dx, ty + dy));
  const isCorner = ({ tx, ty }: Point) =>
    (tx === compound.x + 1 || tx === compound.x + compound.width - 2) && (ty === compound.y + 1 || ty === compound.y + compound.height - 2);

  const scatter = (kind: PropKind, wanted: number, spots: Point[], spacing = 0) => {
    const placed: Point[] = [];
    while (placed.length < wanted && spots.length > 0) {
      const spot = spots.splice(randomInt(rng, 0, spots.length - 1), 1)[0];
      const { tx, ty } = spot;
      if (world.propAt(tx, ty) || isBesideDoor(world, tx, ty)) continue;
      if (gate.some((gap) => Math.hypot(gap.tx - tx, gap.ty - ty) <= 2)) continue;
      if (placed.some((other) => Math.hypot(other.tx - tx, other.ty - ty) < spacing)) continue;
      if (PROP_TYPES[kind].solid && wouldBlockPath(world, tx, ty)) continue;
      world.addProp(kind, tx, ty);
      placed.push(spot);
    }
  };
  scatter('coolingUnit', randomInt(rng, ...COOLING_UNITS), yard.filter(isBesideBuilding));
  scatter('lamp', YARD_LAMPS, yard.filter(isCorner), YARD_LAMP_SPACING);
  if (rng() < DISH_CHANCE) scatter('satelliteDish', 1, yard.filter((spot) => !isBesideBuilding(spot)));
}
