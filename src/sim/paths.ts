import type { Layout } from './layout';
import { PROP_TYPES } from './props';
import type { Rng } from './rng';
import type { Point } from './structures';
import { isOutdoors, Tile, type World } from './world';

// Worn paths across the cave. They all lead back to the spawn, taking the
// easiest way there, so routes that meet carry on as one.

const MAX_WAYPOINTS = 7; // open spots away from any clearing, so that paths span the whole cave
const WAYPOINT_SPACING = 20; // tiles
const WAYPOINT_CLEARANCE = 3; // tiles from the nearest wall
const PLAZA_RADIUS = 2.4; // around the middle of each clearing
const DOOR_PATH_CHANCE = 0.85;
const MAX_DOOR_PATH = 18; // tiles; longer ones look odd

/** Extra cost of a tile by its distance from the nearest obstacle, which keeps paths out in the open. */
const CROWDING = [0, 3, 1.2, 0.4];
const BUSH_COST = 6;
const SIDEWALK_COST = 0.5; // so that paths make use of them
const WANDER = 1.6; // how much random cost there is, which stops paths being straight

export function wearPaths(world: World, rng: Rng, spawn: Point, layout: Layout): void {
  const { width, height } = world;
  const indexOf = ({ tx, ty }: Point) => ty * width + tx;
  const pointAt = (i: number): Point => ({ tx: i % width, ty: Math.floor(i / width) });
  const neighbours = (i: number) => [i - 1, i + 1, i - width, i + width]; // the border is never walkable

  const centres = new Set(layout.clearings.map(indexOf)); // these have a well or campfire on them
  const walkable = new Uint8Array(width * height);
  for (let i = 0; i < walkable.length; i++) {
    const { tx, ty } = pointAt(i);
    const prop = world.propAt(tx, ty);
    const blocked = prop !== undefined && PROP_TYPES[prop.kind].solid && !centres.has(i);
    if (isOutdoors(world.get(tx, ty)) && !blocked) walkable[i] = 1;
  }

  const clearance = distancesFromObstacles(walkable, neighbours);
  const cost = Float64Array.from(walkable, (_, i) => {
    const { tx, ty } = pointAt(i);
    if (world.get(tx, ty) === Tile.Sidewalk) return SIDEWALK_COST;
    const bush = world.propAt(tx, ty)?.kind === 'bush' ? BUSH_COST : 0;
    return 1 + rng() * WANDER + (CROWDING[clearance[i]] ?? 0) + bush;
  });
  const wayBack = easiestWays(indexOf(spawn), walkable, cost, neighbours);

  const wear = (i: number) => {
    const { tx, ty } = pointAt(i);
    if (walkable[i] && world.get(tx, ty) === Tile.Floor) world.set(tx, ty, Tile.Path);
  };
  const isPath = (i: number) => {
    const tile = world.get(i % width, Math.floor(i / width));
    return tile === Tile.Path || tile === Tile.Sidewalk;
  };
  const isReachable = (i: number) => wayBack[i] >= 0;

  // Main paths, two tiles wide
  const stops: Point[] = [spawn, ...layout.clearings];
  for (const { sidewalk } of layout.rows) {
    const middle = { tx: sidewalk.x + (sidewalk.width >> 1), ty: sidewalk.y + (sidewalk.height >> 1) };
    // There might be a lamp on it.
    const spot = [0, 1, -1, width, -width].map((step) => indexOf(middle) + step).find((i) => isPath(i) && isReachable(i));
    if (spot !== undefined) stops.push(pointAt(spot));
  }
  const openSpots = [...clearance.keys()].filter((i) => clearance[i] >= WAYPOINT_CLEARANCE && isReachable(i)).map(pointAt);
  for (let n = 0; n < MAX_WAYPOINTS; n++) {
    // Whichever open spot is farthest from everywhere the paths go already.
    const remoteness = (p: Point) => Math.min(...stops.map((s) => Math.hypot(s.tx - p.tx, s.ty - p.ty)));
    let best: Point | null = null;
    let farthest = WAYPOINT_SPACING;
    for (const spot of openSpots) {
      const distance = remoteness(spot);
      if (distance > farthest) [best, farthest] = [spot, distance];
    }
    if (!best) break;
    stops.push(best);
  }
  for (const stop of stops) {
    for (let i = indexOf(stop); isReachable(i); i = wayBack[i]) {
      for (const part of [i, i + 1, i + width, i + width + 1]) wear(part);
      if (wayBack[i] === i) break;
    }
  }
  for (const { tx, ty } of layout.clearings) {
    const reach = Math.floor(PLAZA_RADIUS);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if (Math.hypot(dx, dy) <= PLAZA_RADIUS) wear(indexOf({ tx: tx + dx, ty: ty + dy }));
      }
    }
  }

  // Narrow ones from front doors to the nearest main path on the way
  for (const { x, y, width: w, height: h } of layout.buildings) {
    if (rng() >= DOOR_PATH_CHANCE) continue;
    const doorstep = doorstepOf(world, { x, y, width: w, height: h });
    if (!doorstep) continue;
    const route: number[] = [];
    let i = indexOf(doorstep);
    while (isReachable(i) && !isPath(i) && route.length <= MAX_DOOR_PATH) {
      route.push(i);
      i = wayBack[i];
    }
    if (isPath(i)) route.forEach(wear);
  }
}

/** The tile outside a house's door. */
function doorstepOf(world: World, { x, y, width, height }: Layout['buildings'][number]): Point | null {
  for (let ty = y; ty < y + height; ty++) {
    for (let tx = x; tx < x + width; tx++) {
      if (world.get(tx, ty) !== Tile.Door) continue;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        if (isOutdoors(world.get(tx + dx, ty + dy))) return { tx: tx + dx, ty: ty + dy };
      }
    }
  }
  return null;
}

/** For each tile, how many steps it is from one that isn't walkable. */
function distancesFromObstacles(walkable: Uint8Array, neighbours: (i: number) => number[]): Int32Array {
  const distance = Int32Array.from(walkable, (open) => (open ? -1 : 0));
  const queue = [...distance.keys()].filter((i) => distance[i] === 0);
  for (const i of queue) {
    for (const n of neighbours(i)) {
      if (distance[n] !== -1) continue; // outside the map is undefined, which also ends here
      distance[n] = distance[i] + 1;
      queue.push(n);
    }
  }
  return distance;
}

/** Dijkstra's algorithm. For each tile, the next one on the way to `start`, or -1 if there's no way. */
function easiestWays(
  start: number,
  walkable: Uint8Array,
  cost: Float64Array,
  neighbours: (i: number) => number[],
): Int32Array {
  const next = new Int32Array(walkable.length).fill(-1);
  const total = new Float64Array(walkable.length).fill(Infinity);
  // A binary heap of tiles, cheapest first.
  const heap: [total: number, tile: number][] = [];
  const push = (entry: [number, number]) => {
    let i = heap.push(entry) - 1;
    for (let parent = (i - 1) >> 1; i > 0 && heap[parent][0] > entry[0]; parent = (i - 1) >> 1) {
      heap[i] = heap[parent];
      heap[parent] = entry;
      i = parent;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length === 0) return top;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
      if (child >= heap.length || heap[child][0] >= last[0]) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
    return top;
  };

  next[start] = start;
  total[start] = 0;
  push([0, start]);
  while (heap.length > 0) {
    const [soFar, i] = pop();
    if (soFar > total[i]) continue; // a cheaper way turned up since
    for (const n of neighbours(i)) {
      if (!walkable[n] || soFar + cost[n] >= total[n]) continue;
      total[n] = soFar + cost[n];
      next[n] = i;
      push([total[n], n]);
    }
  }
  return next;
}
