import type { Building } from './buildings';
import type { Rng } from './rng';
import { Tile, type World } from './world';

export type PropKind = 'trashCan' | 'lamp' | 'bush';

/** A free-standing object, centred on a floor tile. */
export interface Prop {
  id: number;
  kind: PropKind;
  tx: number;
  ty: number;
  hp: number;
  flickers: boolean; // lamps only
}

interface PropType {
  hp: number;
  /** Half the size of the hitbox, px. Must fit inside one tile. */
  halfWidth: number;
  halfHeight: number;
  /** Solid props stop players and bullets. Others let both through, but bullets still damage them. */
  solid: boolean;
}

export const PROP_TYPES: Record<PropKind, PropType> = {
  trashCan: { hp: 3, halfWidth: 5, halfHeight: 4, solid: true },
  lamp: { hp: 4, halfWidth: 3, halfHeight: 3, solid: true },
  bush: { hp: 2, halfWidth: 7, halfHeight: 6, solid: false },
};

const LAMPS_IN_THE_OPEN = 7;
const LAMP_SPACING = 7; // tiles
const FLICKER_EVERY = 3; // one lamp in this many flickers
const MAX_CANS_PER_BUILDING = 3;
const BUSH_CLUMPS = 16;
const MAX_CLUMP_SIZE = 5;

const randomInt = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));

export function placeProps(
  world: World,
  rng: Rng,
  spawn: { tx: number; ty: number },
  buildings: Building[],
): void {
  const lamps: { tx: number; ty: number }[] = [];

  const place = (kind: PropKind, tx: number, ty: number): boolean => {
    if (world.get(tx, ty) !== Tile.Floor || world.propAt(tx, ty)) return false;
    if (Math.abs(tx - spawn.tx) <= 1 && Math.abs(ty - spawn.ty) <= 1) return false;
    if (isBesideDoor(world, tx, ty)) return false;
    if (PROP_TYPES[kind].solid && wouldBlockPath(world, tx, ty)) return false;
    if (kind === 'lamp') {
      if (lamps.some((l) => Math.hypot(l.tx - tx, l.ty - ty) < LAMP_SPACING)) return false;
      lamps.push({ tx, ty });
    }
    const flickers = kind === 'lamp' && lamps.length % FLICKER_EVERY === 1;
    world.addProp(kind, tx, ty, flickers);
    return true;
  };

  for (const { x, y, width, height } of buildings) {
    // A lamp off one corner, and trash cans against the outside walls.
    const [cornerX, cornerY] = [rng() < 0.5 ? x - 1 : x + width, rng() < 0.5 ? y - 1 : y + height];
    place('lamp', cornerX, cornerY);
    const cans = randomInt(rng, 1, MAX_CANS_PER_BUILDING);
    for (let placed = 0, tries = 0; placed < cans && tries < 20; tries++) {
      const along = rng() < 0.5;
      const far = rng() < 0.5;
      const tx = along ? randomInt(rng, x, x + width - 1) : far ? x + width : x - 1;
      const ty = along ? (far ? y + height : y - 1) : randomInt(rng, y, y + height - 1);
      if (place('trashCan', tx, ty)) placed++;
    }
  }

  const randomTile = (): [number, number] => [
    randomInt(rng, 1, world.width - 2),
    randomInt(rng, 1, world.height - 2),
  ];
  for (let placed = 0, tries = 0; placed < LAMPS_IN_THE_OPEN && tries < 300; tries++) {
    if (place('lamp', ...randomTile())) placed++;
  }
  for (let placed = 0, tries = 0; placed < BUSH_CLUMPS && tries < 300; tries++) {
    let [tx, ty] = randomTile();
    if (!place('bush', tx, ty)) continue;
    placed++;
    // Wander from the first bush, planting along the way.
    for (let i = randomInt(rng, 0, MAX_CLUMP_SIZE - 1); i > 0; i--) {
      if (rng() < 0.5) tx += rng() < 0.5 ? -1 : 1;
      else ty += rng() < 0.5 ? -1 : 1;
      place('bush', tx, ty);
    }
  }
}

function isBesideDoor(world: World, tx: number, ty: number): boolean {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => world.get(tx + dx, ty + dy) === Tile.Door);
}

/**
 * Whether filling this tile could cut one side of it off from another. It can't if
 * the walkable tiles next to it all join up within the eight tiles around it.
 */
function wouldBlockPath(world: World, tx: number, ty: number): boolean {
  // Clockwise from the top left, so that odd entries share an edge with the tile.
  const ring = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(([dx, dy]) => {
    const prop = world.propAt(tx + dx, ty + dy);
    return !world.isSolid(tx + dx, ty + dy) && !(prop && PROP_TYPES[prop.kind].solid);
  });
  if (ring.every(Boolean)) return false;
  // Count the separate walkable stretches of the ring that touch the tile's edges.
  let stretches = 0;
  const start = ring.indexOf(false);
  let touches = false;
  for (let i = 1; i <= 8; i++) {
    const at = (start + i) % 8;
    if (ring[at]) {
      if (at % 2 === 1) touches = true;
    } else {
      if (touches) stretches++;
      touches = false;
    }
  }
  return stretches !== 1;
}
