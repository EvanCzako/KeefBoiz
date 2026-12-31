import { randomInt, type Rng } from './rng';
import type { Point, Rect } from './structures';
import { contains } from './world';

// Closets and side rooms, walled off from the main room of bigger buildings.
// This only decides where they go: structures.ts builds them.

/** How long a building's longer side must be to have rooms. */
export const MIN_DIVIDED_SIDE = 9;
const DIVIDED_CHANCE = 0.85;
const SECOND_ROOM_SIDE = 11; // how long the longer side must be for two
const SECOND_ROOM_CHANCE = 0.6;
const FULL_WIDTH_CHANCE = 0.5; // otherwise it's in a corner
const ROOM_FLOOR = [2, 4] as const; // tiles across
const MIN_MAIN_FRACTION = 0.45; // of the floor inside the outer walls
const MAX_TRIES = 40;

export interface FloorPlan {
  /** Each one's floor, along with any of the building's outer walls beside it, but not the walls dividing it off. */
  rooms: Rect[];
  /** Whether a tile is a wall between rooms. */
  isDivider(tx: number, ty: number): boolean;
  /** Whether a tile is floor in the main room, which everything else opens onto. */
  isMain(tx: number, ty: number): boolean;
  /** For each room, the dividing walls that could hold its door. All lead straight to the main room. */
  doorSpots: Point[][];
}

export function planRooms(rng: Rng, site: Rect): FloorPlan {
  let plan = layOut(site, []);
  const longest = Math.max(site.width, site.height);
  if (longest < MIN_DIVIDED_SIDE || rng() >= DIVIDED_CHANCE) return plan;
  const wanted = longest >= SECOND_ROOM_SIDE && rng() < SECOND_ROOM_CHANCE ? 2 : 1;
  for (let tries = 0; plan.rooms.length < wanted && tries < MAX_TRIES; tries++) {
    const candidate = layOut(site, [...plan.rooms, pickRoom(rng, site)]);
    if (isGoodPlan(site, candidate)) plan = candidate;
  }
  return plan;
}

/** A room in one corner, or right across one end. It might not fit. */
function pickRoom(rng: Rng, { x, y, width, height }: Rect): Rect {
  const fullWidth = rng() < FULL_WIDTH_CHANCE;
  const isWide = width > height || (width === height && rng() < 0.5);
  /** Where it starts and its size along one axis, including the outer wall that it's against. */
  const span = (start: number, length: number, full: boolean): [number, number] => {
    const size = randomInt(rng, ...ROOM_FLOOR) + 1;
    const far = rng() < 0.5;
    if (full) return [start, length];
    return [far ? start + length - size : start, size];
  };
  const [roomX, roomWidth] = span(x, width, fullWidth && !isWide);
  const [roomY, roomHeight] = span(y, height, fullWidth && isWide);
  return { x: roomX, y: roomY, width: roomWidth, height: roomHeight };
}

const isInside = ({ x, y, width, height }: Rect, tx: number, ty: number) =>
  tx > x && ty > y && tx < x + width - 1 && ty < y + height - 1;

const grow = ({ x, y, width, height }: Rect): Rect => ({ x: x - 1, y: y - 1, width: width + 2, height: height + 2 });

function layOut(site: Rect, rooms: Rect[]): FloorPlan {
  const inRoom = (tx: number, ty: number) => rooms.some((room) => contains(room, tx, ty));
  const nearRoom = (tx: number, ty: number) => rooms.some((room) => contains(grow(room), tx, ty));
  const isDivider = (tx: number, ty: number) => isInside(site, tx, ty) && !inRoom(tx, ty) && nearRoom(tx, ty);
  const isMain = (tx: number, ty: number) => isInside(site, tx, ty) && !nearRoom(tx, ty);
  const doorSpots = rooms.map((room) => {
    const spots: Point[] = [];
    for (let ty = room.y; ty < room.y + room.height; ty++) {
      for (let tx = room.x; tx < room.x + room.width; tx++) {
        if (!isInside(site, tx, ty)) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (!isDivider(tx + dx, ty + dy) || !isMain(tx + dx * 2, ty + dy * 2)) continue;
          spots.push({ tx: tx + dx, ty: ty + dy });
        }
      }
    }
    return spots;
  });
  return { rooms, isDivider, isMain, doorSpots };
}

/** Rejects plans with overlapping rooms, walls two thick, or a main room that's cramped or in pieces. */
function isGoodPlan(site: Rect, { rooms, isDivider, isMain, doorSpots }: FloorPlan): boolean {
  if (doorSpots.some((spots) => spots.length === 0)) return false;
  // Rooms can share a wall, but no less than that.
  const overlap = rooms.some((a, i) =>
    rooms.slice(i + 1).some((b) => {
      const { x, y, width, height } = grow(a);
      return x < b.x + b.width && b.x < x + width && y < b.y + b.height && b.y < y + height;
    }),
  );
  if (overlap) return false;

  const { x, y, width, height } = site;
  const isWall = (tx: number, ty: number) => !isInside(site, tx, ty) || isDivider(tx, ty);
  const main: Point[] = [];
  const roomy = new Set<number>(); // main floor that's in some 2x2 block of it
  const idOf = (tx: number, ty: number) => (ty - y) * width + tx - x;
  for (let ty = y; ty < y + height - 1; ty++) {
    for (let tx = x; tx < x + width - 1; tx++) {
      if (isMain(tx, ty)) main.push({ tx, ty });
      const block = [[tx, ty], [tx + 1, ty], [tx, ty + 1], [tx + 1, ty + 1]] as const;
      if (block.every(([bx, by]) => isWall(bx, by))) return false;
      if (block.every(([bx, by]) => isMain(bx, by))) for (const [bx, by] of block) roomy.add(idOf(bx, by));
    }
  }
  if (main.length < (width - 2) * (height - 2) * MIN_MAIN_FRACTION || roomy.size < main.length) return false;

  const reached = new Set([idOf(main[0].tx, main[0].ty)]);
  const queue = [main[0]];
  for (const { tx, ty } of queue) {
    for (const [nx, ny] of [[tx + 1, ty], [tx - 1, ty], [tx, ty + 1], [tx, ty - 1]]) {
      if (!isMain(nx, ny) || reached.has(idOf(nx, ny))) continue;
      reached.add(idOf(nx, ny));
      queue.push({ tx: nx, ty: ny });
    }
  }
  return reached.size === main.length;
}
