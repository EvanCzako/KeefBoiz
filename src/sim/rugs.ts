import { isBesideDoor, type PropKind } from './props';
import { randomInt, type Rng } from './rng';
import type { Point, Rect } from './structures';
import type { World } from './world';

// Rugs are only for show, so they're kept apart from props: they cover several
// tiles, and other things stand on them.

const SIZES = [[2, 2], [3, 2], [2, 3], [3, 3], [4, 3]] as const;
const MIN_FLOOR = 9; // tiles in the room
const MAX_SHARE = 0.6; // of the room's floor
/** These look wrong with a rug poking out from under them. */
const NOT_ON_RUGS: readonly PropKind[] = ['wardrobe', 'fridge', 'tv', 'radio'];

/** Lays a rug somewhere in a room with this floor, under its table if there is one. */
export function layRug(world: World, rng: Rng, floor: Point[]): void {
  if (floor.length < MIN_FLOOR) return;
  const open = new Set(floor.map(({ tx, ty }) => ty * world.width + tx));
  let best: { rug: Rect; score: number } | undefined;
  for (const { tx: x, ty: y } of floor) {
    const [width, height] = SIZES[randomInt(rng, 0, SIZES.length - 1)];
    if (width * height > floor.length * MAX_SHARE) continue;
    let score = width * height * 0.3 + rng() * 2;
    let fits = true;
    for (let ty = y; ty < y + height; ty++) {
      for (let tx = x; tx < x + width; tx++) {
        const kind = world.propAt(tx, ty)?.kind;
        if (!open.has(ty * world.width + tx) || isBesideDoor(world, tx, ty) || (kind && NOT_ON_RUGS.includes(kind))) fits = false;
        if (kind === 'table') score += 3;
        if (kind === 'chair') score += 1;
      }
    }
    if (fits && (!best || score > best.score)) best = { rug: { x, y, width, height }, score };
  }
  if (best) world.rugs.push(best.rug);
}
