import { randomInt, type Rng } from './rng';
import { buildHouse, type Point, type Rect } from './structures';
import { contains, Tile, type World } from './world';

// Rows of houses with their fronts in line, along a straight sidewalk. They run
// across or down the map, with houses on one side or facing each other.

const BOTH_SIDES_CHANCE = 0.5;
const HOUSES_ONE_SIDE = [3, 4] as const;
const HOUSES_EACH_SIDE = [2, 3] as const;
const FRONTAGE = [5, 8] as const; // tiles along the sidewalk
const LONG_FRONTAGE = [9, 11] as const;
const LONG_CHANCE = 0.2;
const DEPTH = [5, 8] as const;
const GAP = [2, 3] as const; // between neighbours, as anywhere else
const STAGGER = [0, 3] as const; // how far one side starts after the other
const LAMP_EVERY = 7; // tiles

/** A row's shape, relative to its top left corner. */
export interface Row {
  width: number;
  height: number;
  houses: Rect[];
  sidewalk: Rect;
  lamps: Point[];
}

/** `small` rows have two houses a side, for when there's less space. */
export function planRow(rng: Rng, small: boolean): Row {
  const runsAcross = rng() < 0.5;
  const isFacing = rng() < BOTH_SIDES_CHANCE;
  const [fewest, most] = isFacing ? HOUSES_EACH_SIDE : HOUSES_ONE_SIDE;
  const count = () => (small ? 2 : randomInt(rng, fewest, most));
  const pickLength = () => (rng() < LONG_CHANCE ? randomInt(rng, ...LONG_FRONTAGE) : randomInt(rng, ...FRONTAGE));

  const planSide = (start: number) =>
    Array.from({ length: count() }, () => {
      const house = { start, length: pickLength(), depth: randomInt(rng, ...DEPTH) };
      start += house.length + randomInt(rng, ...GAP);
      return house;
    });
  // `near` houses are above or left of the sidewalk, and `far` ones are below or right.
  const offsets = isFacing && rng() < 0.5 ? [0, randomInt(rng, ...STAGGER)] : isFacing ? [randomInt(rng, ...STAGGER), 0] : [0, 0];
  const isNear = isFacing || rng() < 0.6;
  const near = isNear ? planSide(offsets[0]) : [];
  const far = isFacing || !isNear ? planSide(offsets[1]) : [];

  const all = [...near, ...far];
  const first = Math.min(...all.map((house) => house.start));
  const length = Math.max(...all.map((house) => house.start + house.length)) - first;
  const nearDepth = Math.max(0, ...near.map((house) => house.depth));
  const paved = isFacing ? 3 : 2;
  const total = nearDepth + paved + Math.max(0, ...far.map((house) => house.depth));

  /** From distances along and across the sidewalk to tiles. */
  const rect = (along: number, across: number, long: number, deep: number): Rect =>
    runsAcross
      ? { x: along - first, y: across, width: long, height: deep }
      : { x: across, y: along - first, width: deep, height: long };

  // Down the middle, or along the open side.
  const lampAcross = isFacing ? nearDepth + 1 : isNear ? nearDepth + paved : -1;
  const lampCount = Math.max(2, Math.round(length / LAMP_EVERY));
  const lamps = Array.from({ length: lampCount }, (_, i) => {
    const { x, y } = rect(first + Math.floor(((i + 0.5) * length) / lampCount), lampAcross, 1, 1);
    return { tx: x, ty: y };
  });
  return {
    ...(runsAcross ? { width: length, height: total } : { width: total, height: length }),
    houses: [
      ...near.map((house) => rect(house.start, nearDepth - house.depth, house.length, house.depth)),
      ...far.map((house) => rect(house.start, nearDepth + paved, house.length, house.depth)),
    ],
    sidewalk: rect(first, nearDepth, length, paved),
    lamps,
  };
}

/** The same row, with its top left corner here. */
export function moveRow(row: Row, x: number, y: number): Row {
  const move = (rect: Rect): Rect => ({ ...rect, x: rect.x + x, y: rect.y + y });
  return {
    ...row,
    houses: row.houses.map(move),
    sidewalk: move(row.sidewalk),
    lamps: row.lamps.map(({ tx, ty }) => ({ tx: tx + x, ty: ty + y })),
  };
}

/** Builds the houses, each with its front door on the sidewalk, then paves it. */
export function buildRow(world: World, rng: Rng, { houses, sidewalk }: Row): void {
  for (const house of houses) {
    // Whichever wall touches the sidewalk. Corners can't have doors, so there's no mistaking the side.
    const isFront = ({ tx, ty }: Point) => [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => contains(sidewalk, tx + dx, ty + dy));
    buildHouse(world, rng, house, { isFront });
  }
  const { x, y, width, height } = sidewalk;
  for (let ty = y - 1; ty <= y + height; ty++) {
    for (let tx = x - 1; tx <= x + width; tx++) {
      if (contains(sidewalk, tx, ty)) world.set(tx, ty, Tile.Sidewalk);
      else if (!houses.some((house) => contains(house, tx, ty))) world.set(tx, ty, Tile.Floor);
    }
  }
}
