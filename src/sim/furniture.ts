import type { Layout } from './layout';
import { isBesideDoor, PROP_TYPES, wouldBlockPath, type Facing, type PropKind } from './props';
import { randomInt, type Rng } from './rng';
import type { Rect } from './structures';
import { Tile, type World } from './world';

// Furniture inside houses. Placed after everything else, so that changing it
// leaves the rest of an existing seed's map alone.

const FURNISHED_CHANCE = 0.7;
const TABLE_CHANCE = 0.85;
const CHAIRS = [1, 3] as const; // per table, if they fit
const FLOOR_LAMP_CHANCE = 0.6;
const SPARE_CHAIR_CHANCE = 0.3;
const ROOM_FOR_TWO_TABLES = 20; // floor tiles
// In tiles, so that chairs don't bunch up
const TABLE_SPACING = 4;
const SPARE_CHAIR_SPACING = 2.5; // from any table or other chair

/** Where a chair can go relative to its table, and which way it then faces. */
const SEATS: readonly { dx: number; dy: number; facing: Facing }[] = [
  { dx: -1, dy: 0, facing: 'right' },
  { dx: 1, dy: 0, facing: 'left' },
  { dx: 0, dy: -1, facing: 'down' },
  { dx: 0, dy: 1, facing: 'up' },
];

export function furnishHouses(world: World, rng: Rng, layout: Layout): void {
  for (const house of layout.buildings) if (rng() < FURNISHED_CHANCE) furnish(world, rng, house);
}

function furnish(world: World, rng: Rng, house: Rect): void {
  const left = house.x + 1;
  const top = house.y + 1;
  const right = house.x + house.width - 2;
  const bottom = house.y + house.height - 2;

  const fits = (kind: PropKind, tx: number, ty: number): boolean =>
    world.get(tx, ty) === Tile.WoodFloor &&
    !world.propAt(tx, ty) &&
    !isBesideDoor(world, tx, ty) &&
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
      const tx = randomInt(rng, left, right);
      const ty = randomInt(rng, top, bottom);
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
    for (let tries = 0; tries < 8; tries++) {
      const tx = rng() < 0.5 ? left : right;
      const ty = rng() < 0.5 ? top : bottom;
      if (!fits(kind, tx, ty)) continue;
      if (kind === 'chair' && isNear(['table', 'chair'], SPARE_CHAIR_SPACING, tx, ty)) continue;
      world.addProp(kind, tx, ty, { facing });
      return;
    }
  };

  if (rng() < TABLE_CHANCE) addTable();
  if ((right - left + 1) * (bottom - top + 1) >= ROOM_FOR_TWO_TABLES && rng() < 0.5) addTable();
  if (rng() < FLOOR_LAMP_CHANCE) addInCorner('floorLamp');
  if (rng() < SPARE_CHAIR_CHANCE) addInCorner('chair', 'down');
}
