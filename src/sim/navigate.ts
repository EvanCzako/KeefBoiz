import { MinHeap } from './heap';
import { PROP_TYPES } from './props';
import type { Point } from './structures';
import { isClosedDoor, isWindow, TILE_SIZE, type World } from './world';

// How villagers find their way about, and what they can see. They go from the
// middle of one tile to the middle of the next, diagonally where there's room.

export interface Spot {
  x: number; // px
  y: number;
}

/** Somewhere to keep away from, though not at any cost. */
export interface Hazard extends Spot {
  radius: number; // px
}

const DOOR_COST = 2; // for having to open one
const HAZARD_COST = 10; // per tile in the middle of one, less towards its edge
const SIGHT_STEP = 4; // px

const STEPS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
] as const;

export const tileOf = ({ x, y }: Spot): Point => ({ tx: Math.floor(x / TILE_SIZE), ty: Math.floor(y / TILE_SIZE) });
export const middleOf = ({ tx, ty }: Point): Spot => ({ x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE });
export const distanceBetween = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

/** Everywhere that can be walked to from somewhere, and the way there. */
export interface Reach {
  /** Cheapest first. Costs are in tiles, plus extra for doors and hazards. */
  tiles: (Point & { cost: number })[];
  /** Infinite for anywhere that wasn't reached. */
  costTo(tile: Point): number;
  /** The middles of the tiles on the way, including the first and last. */
  routeTo(tile: Point): Spot[];
}

interface ExploreOptions {
  maxCost: number;
  /** Whether they're willing to open doors. */
  opensDoors: boolean;
  hazards?: readonly Hazard[];
  /** Tiles that can't be walked through at the moment. */
  blocked?: readonly Point[];
}

/** Dijkstra's algorithm, as far as `maxCost`. */
export function explore(world: World, start: Point, { maxCost, opensDoors, hazards = [], blocked = [] }: ExploreOptions): Reach {
  const { width, height } = world;
  const indexOf = ({ tx, ty }: Point) => ty * width + tx;
  const canEnter = (tx: number, ty: number): boolean => {
    if (blocked.some((tile) => tile.tx === tx && tile.ty === ty)) return false;
    if (!world.isDryLand(tx, ty) && !(opensDoors && isClosedDoor(world.get(tx, ty)))) return false;
    const prop = world.propAt(tx, ty);
    return !(prop && PROP_TYPES[prop.kind].solid);
  };
  const extraCost = (tx: number, ty: number): number => {
    let extra = isClosedDoor(world.get(tx, ty)) ? DOOR_COST : 0;
    const middle = middleOf({ tx, ty });
    for (const hazard of hazards) extra += HAZARD_COST * Math.max(0, 1 - distanceBetween(middle, hazard) / hazard.radius);
    return extra;
  };

  // Each tile is looked at from up to eight sides, so only work it out once.
  const entryCosts = new Float64Array(width * height).fill(-1);
  /** Infinite for tiles that can't be entered. */
  const costToEnter = (tx: number, ty: number): number => {
    const i = indexOf({ tx, ty });
    if (entryCosts[i] < 0) entryCosts[i] = canEnter(tx, ty) ? extraCost(tx, ty) : Infinity;
    return entryCosts[i];
  };

  const costs = new Float64Array(width * height).fill(Infinity);
  const cameFrom = new Int32Array(width * height).fill(-1);
  const tiles: Reach['tiles'] = [];
  const heap = new MinHeap();
  costs[indexOf(start)] = 0;
  heap.push(0, indexOf(start));
  while (heap.size > 0) {
    const [cost, i] = heap.pop();
    if (cost > costs[i]) continue; // a cheaper way turned up since
    const [tx, ty] = [i % width, Math.floor(i / width)];
    tiles.push({ tx, ty, cost });
    for (const [dx, dy] of STEPS) {
      const next = { tx: tx + dx, ty: ty + dy };
      if (!world.inBounds(next.tx, next.ty)) continue;
      const extra = costToEnter(next.tx, next.ty);
      const n = indexOf(next);
      if (cost + 1 + extra >= costs[n]) continue;
      const isDiagonal = dx !== 0 && dy !== 0;
      // Not through doors, or round corners too tight for them.
      if (isDiagonal && !(world.isDryLand(next.tx, next.ty) && isOpen(world, tx + dx, ty) && isOpen(world, tx, ty + dy))) continue;
      const total = cost + (isDiagonal ? Math.SQRT2 : 1) + extra;
      if (total > maxCost || total >= costs[n]) continue;
      costs[n] = total;
      cameFrom[n] = i;
      heap.push(total, n);
    }
  }

  return {
    tiles,
    costTo: (tile) => (world.inBounds(tile.tx, tile.ty) ? costs[indexOf(tile)] : Infinity),
    routeTo: (tile) => {
      const route: Spot[] = [];
      for (let i = indexOf(tile); i >= 0; i = cameFrom[i]) route.push(middleOf({ tx: i % width, ty: Math.floor(i / width) }));
      return route.reverse();
    },
  };
}

/** Whether a tile has nothing at all in the way. */
function isOpen(world: World, tx: number, ty: number): boolean {
  const prop = world.propAt(tx, ty);
  return world.isDryLand(tx, ty) && !(prop && PROP_TYPES[prop.kind].solid);
}

/** Whether there's a clear view from one place to another. Walls and closed doors block it, but windows don't. */
export function canSee(world: World, from: Spot, to: Spot): boolean {
  const steps = Math.ceil(distanceBetween(from, to) / SIGHT_STEP);
  for (let i = 1; i < steps; i++) {
    const { tx, ty } = tileOf({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    if (world.isSolid(tx, ty) && !isWindow(world.get(tx, ty))) return false;
  }
  return true;
}
