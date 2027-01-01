import type { Layout } from './layout';
import { footKind, isBesideDoor, PROP_TYPES, wouldBlockPath, type Facing, type PropKind } from './props';
import { randomInt, type Rng } from './rng';
import { layRug } from './rugs';
import type { Point, Rect } from './structures';
import { contains, isWindow, Tile, type World } from './world';

// Furniture inside houses. Placed after everything else, so that changing it
// leaves the rest of an existing seed's map alone.

const FURNISHED_CHANCE = 0.7;
const TABLE_CHANCE = 0.85;
const CHAIRS = [1, 3] as const; // per table, if they fit
const FLOOR_LAMP_CHANCE = 0.6;
const SPARE_CHAIR_CHANCE = 0.3;
const FRIDGE_CHANCE = 0.6; // per house, in any of its rooms
const WARDROBE_CHANCE = 0.35; // per room
const BEDROOM_WARDROBE_CHANCE = 0.65;
const BED_CHANCE = 0.65; // per house
const SECOND_BED_CHANCE = 0.35; // given another room for it
const BED_IN_SIDE_ROOM_CHANCE = 0.8; // if there is one
const BATHROOM_CHANCE = 0.7; // per house with side rooms
const TV_CHANCE = 0.45; // per house
const TV_CHAIR_CHANCE = 0.8;
const RADIO_CHANCE = 0.35; // per house
const RUG_CHANCE = 0.65; // per room but the bathroom
// In floor tiles
const ROOM_FOR_A_TABLE = 8;
const ROOM_FOR_TWO_TABLES = 20;
const ROOM_FOR_THREE_TABLES = 40;
// In tiles, so that chairs don't bunch up
const TABLE_SPACING = 4;
const ENTRANCE_REACH = 2; // kept clear around the inside of the front door
const SPARE_CHAIR_SPACING = 2.5; // from any table or other chair

/** Where a chair can go relative to its table, and which way it then faces. */
const SEATS: readonly { dx: number; dy: number; facing: Facing }[] = [
  { dx: -1, dy: 0, facing: 'right' },
  { dx: 1, dy: 0, facing: 'left' },
  { dx: 0, dy: -1, facing: 'down' },
  { dx: 0, dy: 1, facing: 'up' },
];

/** Whether this is used from the tile below it, which has to stay clear. */
const needsFront = (kind?: PropKind) => kind === 'wardrobe' || kind === 'fridge' || kind === 'toilet' || kind === 'tv';

/** What a room gets for certain, if it fits. */
interface Purpose {
  isBathroom: boolean; // and nothing else
  hasFridge: boolean;
  hasBed: boolean;
  hasTv: boolean;
  hasRadio: boolean;
}

export function furnishHouses(world: World, rng: Rng, layout: Layout): void {
  for (const house of layout.buildings) {
    if (rng() >= FURNISHED_CHANCE) continue;
    const rooms = [undefined, ...world.rooms.filter((room) => contains(house, room.x, room.y))];
    const bathroom = rooms.length > 1 && rng() < BATHROOM_CHANCE ? rooms[randomInt(rng, 1, rooms.length - 1)] : undefined;
    // The main room is always first.
    const others = rooms.filter((room) => !room || room !== bathroom);
    const pickRoom = (first = 0) => randomInt(rng, first, others.length - 1);
    const kitchen = rng() < FRIDGE_CHANCE ? pickRoom() : -1;
    const bedrooms = new Set<number>();
    if (rng() < BED_CHANCE) {
      const inSideRoom = others.length > 1 && rng() < BED_IN_SIDE_ROOM_CHANCE;
      bedrooms.add(inSideRoom ? pickRoom(1) : 0);
      if (others.length > 1 && rng() < SECOND_BED_CHANCE) bedrooms.add(pickRoom());
    }
    const tvRoom = rng() < TV_CHANCE ? pickRoom() : -1;
    const radioRoom = rng() < RADIO_CHANCE ? pickRoom() : -1;
    others.forEach((room, i) =>
      furnish(world, rng, house, room, {
        isBathroom: false,
        hasFridge: i === kitchen,
        hasBed: bedrooms.has(i),
        hasTv: i === tvRoom,
        hasRadio: i === radioRoom,
      }),
    );
    if (bathroom) {
      furnish(world, rng, house, bathroom, { isBathroom: true, hasFridge: false, hasBed: false, hasTv: false, hasRadio: false });
    }
  }
}

/** Furnishes one of a house's side rooms, or its main room if none is given. */
function furnish(world: World, rng: Rng, house: Rect, room: Rect | undefined, purpose: Purpose): void {
  const { isBathroom, hasFridge, hasBed, hasTv, hasRadio } = purpose;
  const left = house.x + 1;
  const top = house.y + 1;
  const right = house.x + house.width - 2;
  const bottom = house.y + house.height - 2;

  const floor: Point[] = [];
  for (let ty = top; ty <= bottom; ty++) {
    for (let tx = left; tx <= right; tx++) {
      if (world.get(tx, ty) === Tile.WoodFloor && world.roomAt(tx, ty) === room) floor.push({ tx, ty });
    }
  }
  const corners = floor.filter(
    ({ tx, ty }) =>
      (world.isSolid(tx - 1, ty) || world.isSolid(tx + 1, ty)) && (world.isSolid(tx, ty - 1) || world.isSolid(tx, ty + 1)),
  );
  const pick = (spots: Point[]) => spots[randomInt(rng, 0, spots.length - 1)];

  /** Whether this is just inside the front door, including either side of it. */
  const isInEntrance = (tx: number, ty: number): boolean => {
    for (let y = ty - ENTRANCE_REACH; y <= ty + ENTRANCE_REACH; y++) {
      for (let x = tx - ENTRANCE_REACH; x <= tx + ENTRANCE_REACH; x++) {
        if (world.get(x, y) === Tile.Door && Math.hypot(x - tx, y - ty) <= ENTRANCE_REACH) return true;
      }
    }
    return false;
  };

  /** Kept clear for getting into beds and baths. */
  const bedsides: Point[] = [];

  const fits = (kind: PropKind, tx: number, ty: number): boolean =>
    world.get(tx, ty) === Tile.WoodFloor &&
    !world.propAt(tx, ty) &&
    !isBesideDoor(world, tx, ty) &&
    !isInEntrance(tx, ty) &&
    !bedsides.some((side) => side.tx === tx && side.ty === ty) &&
    !needsFront(world.propAt(tx, ty - 1)?.kind) && // leave space to stand in front
    world.propAt(tx - 1, ty)?.kind !== 'fridge' && // and for its door to open
    !(PROP_TYPES[kind].solid && wouldBlockPath(world, tx, ty));

  /** Whether any of these kinds of furniture in this house is closer than `spacing`. */
  const isNear = (kinds: PropKind[], spacing: number, tx: number, ty: number): boolean => {
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const prop = world.propAt(x, y);
        if (prop && kinds.includes(prop.kind) && Math.hypot(x - tx, y - ty) < spacing) return true;
      }
    }
    return false;
  };

  /** A table with chairs. Tries again elsewhere if there's no room for even one chair. */
  const addTable = (): void => {
    for (let tries = 0; tries < 20; tries++) {
      const { tx, ty } = pick(floor);
      if (!fits('table', tx, ty) || isNear(['table'], TABLE_SPACING, tx, ty)) continue;
      const table = world.addProp('table', tx, ty);

      const wanted = randomInt(rng, ...CHAIRS);
      let placed = 0;
      const seats = [...SEATS];
      while (seats.length > 0 && placed < wanted) {
        const { dx, dy, facing } = seats.splice(randomInt(rng, 0, seats.length - 1), 1)[0];
        if (!fits('chair', tx + dx, ty + dy)) continue;
        world.addProp('chair', tx + dx, ty + dy, { facing });
        placed++;
      }
      if (placed > 0) return;
      world.removeProp(table);
    }
  };

  const addInCorner = (kind: PropKind, facing?: Facing): void => {
    for (let tries = 0; tries < 8 && corners.length > 0; tries++) {
      const { tx, ty } = pick(corners);
      if (!fits(kind, tx, ty)) continue;
      if (kind === 'chair' && isNear(['table', 'chair'], SPARE_CHAIR_SPACING, tx, ty)) continue;
      world.addProp(kind, tx, ty, { facing });
      return;
    }
  };

  /** For tall things, which face down the screen: puts one with its back to a wall and open floor in front. */
  const addAgainstWall = (kind: PropKind): Point | undefined => {
    const spots = floor.filter(
      ({ tx, ty }) =>
        world.isSolid(tx, ty - 1) &&
        !isWindow(world.get(tx, ty - 1)) &&
        world.get(tx, ty + 1) === Tile.WoodFloor &&
        !world.propAt(tx, ty + 1) &&
        !(kind === 'fridge' && world.propAt(tx + 1, ty)) && // room for its door
        fits(kind, tx, ty),
    );
    if (spots.length === 0) return undefined;
    const spot = pick(spots);
    world.addProp(kind, spot.tx, spot.ty);
    return spot;
  };

  /** A bed or bath with its head against a wall, that can be got at from at least one side. */
  const addLying = (kind: 'bed' | 'bath'): void => {
    const foot = footKind(kind)!;
    const spots = floor.filter(({ tx, ty }) => world.isSolid(tx, ty - 1) && !isWindow(world.get(tx, ty - 1)) && fits(kind, tx, ty));
    while (spots.length > 0) {
      const { tx, ty } = spots.splice(randomInt(rng, 0, spots.length - 1), 1)[0];
      const head = world.addProp(kind, tx, ty);
      const isFree = (x: number, y: number) => world.get(x, y) === Tile.WoodFloor && !world.propAt(x, y);
      const side = [-1, 1].find((dx) => isFree(tx + dx, ty) && isFree(tx + dx, ty + 1));
      if (side !== undefined && fits(foot, tx, ty + 1)) {
        world.addProp(foot, tx, ty + 1);
        bedsides.push({ tx: tx + side, ty: ty + 1 });
        return;
      }
      world.removeProp(head);
    }
  };

  if (isBathroom) {
    addLying('bath'); // first, as it's harder to fit
    addAgainstWall('toilet');
    return;
  }
  if (hasBed) addLying('bed');
  if (hasFridge) addAgainstWall('fridge');
  const tv = hasTv ? addAgainstWall('tv') : undefined;
  if (tv && rng() < TV_CHAIR_CHANCE && fits('chair', tv.tx, tv.ty + 2)) world.addProp('chair', tv.tx, tv.ty + 2, { facing: 'up' });
  if (rng() < (hasBed ? BEDROOM_WARDROBE_CHANCE : WARDROBE_CHANCE)) addAgainstWall('wardrobe');
  if (floor.length >= ROOM_FOR_A_TABLE && rng() < TABLE_CHANCE) addTable();
  for (const size of [ROOM_FOR_TWO_TABLES, ROOM_FOR_THREE_TABLES]) {
    if (floor.length >= size && rng() < 0.5) addTable();
  }
  if (hasRadio) addInCorner('radio');
  if (rng() < FLOOR_LAMP_CHANCE) addInCorner('floorLamp');
  if (rng() < SPARE_CHAIR_CHANCE) addInCorner('chair', 'down');
  if (rng() < RUG_CHANCE) layRug(world, rng, floor);
}
