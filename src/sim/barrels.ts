import { isClearGround } from './ground';
import type { Layout } from './layout';
import { randomInt, type Rng } from './rng';
import type { Point } from './structures';
import type { World } from './world';

// Explosive barrels, in small groups. Placed after everything but the wild
// things, so that changing them leaves the rest of an existing seed's map alone.

const GROUPS = [5, 7] as const;
const GROUP_SIZE = [1, 3] as const;
const BY_BUILDING_CHANCE = 0.35; // houses and ruins; the rest are anywhere outdoors
/** In tiles. Far enough apart that one group can't set off another, which would make for a lot of flashing. */
const GROUP_SPACING = 9;
const SPAWN_CLEARANCE = 7; // tiles

export function placeBarrels(world: World, rng: Rng, spawn: Point, layout: Layout): void {
  const buildings = [...layout.buildings, ...layout.ruins];
  const groups: Point[] = [];

  const pickSpot = (): Point => {
    if (rng() >= BY_BUILDING_CHANCE || buildings.length === 0) {
      return { tx: randomInt(rng, 1, world.width - 2), ty: randomInt(rng, 1, world.height - 2) };
    }
    const { x, y, width, height } = buildings[randomInt(rng, 0, buildings.length - 1)];
    const far = rng() < 0.5;
    return rng() < 0.5
      ? { tx: randomInt(rng, x, x + width - 1), ty: far ? y + height : y - 1 }
      : { tx: far ? x + width : x - 1, ty: randomInt(rng, y, y + height - 1) };
  };

  const wanted = randomInt(rng, ...GROUPS);
  for (let tries = 0; groups.length < wanted && tries < 400; tries++) {
    const { tx, ty } = pickSpot();
    if (!isClearGround(world, tx, ty) || Math.hypot(tx - spawn.tx, ty - spawn.ty) < SPAWN_CLEARANCE) continue;
    if (groups.some((group) => Math.hypot(group.tx - tx, group.ty - ty) < GROUP_SPACING)) continue;
    groups.push({ tx, ty });
    world.addProp('barrel', tx, ty);
    let more = randomInt(rng, ...GROUP_SIZE) - 1;
    for (let i = 0; i < 8 && more > 0; i++) {
      const [x, y] = [tx + randomInt(rng, -1, 1), ty + randomInt(rng, -1, 1)];
      if (!isClearGround(world, x, y)) continue;
      world.addProp('barrel', x, y);
      more--;
    }
  }
}
