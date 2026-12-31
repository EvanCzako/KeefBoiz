import type { Layout } from './layout';
import { randomInt, type Rng } from './rng';
import type { Point, Rect } from './structures';
import { isClosedDoor, Tile, type World } from './world';

export type PropKind =
  | 'trashCan'
  | 'lamp'
  | 'bush'
  | 'crate'
  | 'well'
  | 'campfire'
  | 'table'
  | 'chair'
  | 'floorLamp'
  | 'wardrobe'
  | 'fridge'
  | 'sconce'
  | 'barrel'
  | 'bed'
  | 'bedFoot'
  | 'outhouse'
  | 'boulder'
  | 'stump'
  | 'log'
  | 'mushroom'
  | 'reeds'
  | 'lilyPad'
  | 'tree'
  | 'deadTree';

export type Facing = 'up' | 'down' | 'left' | 'right';

/** An object centred on a floor tile, or for sconces, hanging on the outside of a wall tile. */
export interface Prop {
  id: number;
  kind: PropKind;
  tx: number;
  ty: number;
  hp: number;
  flickers: boolean; // lamps only
  on: boolean; // whether a lamp is lit, a fridge or outhouse is open, or a barrel is burning
  facing: Facing; // chairs, and the way out from the wall for sconces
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
  crate: { hp: 2, halfWidth: 6, halfHeight: 5, solid: true },
  well: { hp: 10, halfWidth: 7, halfHeight: 6, solid: true },
  campfire: { hp: 3, halfWidth: 5, halfHeight: 4, solid: true },
  table: { hp: 3, halfWidth: 7, halfHeight: 5, solid: true },
  chair: { hp: 2, halfWidth: 5, halfHeight: 4, solid: true },
  floorLamp: { hp: 2, halfWidth: 3, halfHeight: 3, solid: true },
  wardrobe: { hp: 4, halfWidth: 7, halfHeight: 5, solid: true },
  fridge: { hp: 6, halfWidth: 6, halfHeight: 5, solid: true },
  barrel: { hp: 3, halfWidth: 5, halfHeight: 4, solid: true }, // burns once damaged, and explodes when destroyed
  // Two tiles long. The head is the one that matters: it takes any damage for both, and they break together.
  bed: { hp: 4, halfWidth: 7, halfHeight: 8, solid: true },
  bedFoot: { hp: 4, halfWidth: 7, halfHeight: 8, solid: true },
  outhouse: { hp: 5, halfWidth: 8, halfHeight: 6, solid: true }, // lets out gas when destroyed
  boulder: { hp: 9, halfWidth: 7, halfHeight: 5, solid: true },
  stump: { hp: 4, halfWidth: 6, halfHeight: 4, solid: true },
  log: { hp: 4, halfWidth: 8, halfHeight: 4, solid: true },
  mushroom: { hp: 1, halfWidth: 5, halfHeight: 4, solid: false },
  reeds: { hp: 1, halfWidth: 5, halfHeight: 5, solid: false },
  lilyPad: { hp: 1, halfWidth: 0, halfHeight: 0, solid: false }, // flat, so shots pass over it
  // Shots only hit it by hitting the wall it's on: see Simulation.bulletHitsTile().
  sconce: { hp: 1, halfWidth: 3, halfHeight: 3, solid: false },
  // Only the trunk
  tree: { hp: 6, halfWidth: 4, halfHeight: 3, solid: true },
  deadTree: { hp: 4, halfWidth: 4, halfHeight: 3, solid: true },
};

/** Whether this is something that can be switched on and off. */
export const isLamp = (kind: PropKind) => kind === 'lamp' || kind === 'floorLamp' || kind === 'sconce';

export function facingStep(facing: Facing): { dx: number; dy: number } {
  if (facing === 'left' || facing === 'right') return { dx: facing === 'left' ? -1 : 1, dy: 0 };
  return { dx: 0, dy: facing === 'up' ? -1 : 1 };
}

/** The open tile that a prop belongs to: its own, or for a sconce, the one outside its wall. */
export function groundTile({ kind, tx, ty, facing }: Prop): Point {
  if (kind !== 'sconce') return { tx, ty };
  const { dx, dy } = facingStep(facing);
  return { tx: tx + dx, ty: ty + dy };
}

/** Whether the interact key changes this prop's `on`. */
export const isSwitchable = (kind: PropKind) => isLamp(kind) || kind === 'fridge' || kind === 'outhouse';

/** Whether these are off, closed or unlit to begin with. */
export const startsOff = (kind: PropKind) => kind === 'fridge' || kind === 'outhouse' || kind === 'barrel';

const FURNITURE: readonly PropKind[] = ['table', 'chair', 'floorLamp', 'wardrobe', 'fridge', 'bed', 'bedFoot'];
/** Whether this belongs inside houses. */
export const isFurniture = (kind: PropKind) => FURNITURE.includes(kind);

const LAMP_SPACING = 6; // tiles
const FLICKER_EVERY = 3; // one lamp in this many flickers

// Beside each house
const HOUSE_LAMP_CHANCE = 0.85;
const HOUSE_CAN_CHANCE = 0.45;
const SECOND_CAN_CHANCE = 0.25; // given a first
const HOUSE_CRATES_CHANCE = 0.35;
const HOUSE_CRATES = [1, 2] as const; // given any

const LAMP_CAN_CHANCE = 0.2; // beside any lamp

// Out in the open, so that not everything is by a house
const STRAY_LAMPS = 2;
const BUSH_CLUMPS = 13;
const MAX_CLUMP_SIZE = 5;
const LAKESIDE_BUSHES = [3, 6] as const;

export function placeProps(world: World, rng: Rng, spawn: Point, layout: Layout): void {
  const lamps: Point[] = [];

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
    world.addProp(kind, tx, ty, { flickers });
    return true;
  };

  /** Tries random positions until `count` props are placed or it runs out of patience. */
  const scatter = (kind: PropKind, count: number, position: () => [number, number]): void => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 30; tries++) {
      if (place(kind, ...position())) placed++;
    }
  };

  /** Bushes wandering out from a starting point. */
  const plantClump = (tx: number, ty: number): boolean => {
    if (!place('bush', tx, ty)) return false;
    for (let i = randomInt(rng, 0, MAX_CLUMP_SIZE - 1); i > 0; i--) {
      if (rng() < 0.5) tx += rng() < 0.5 ? -1 : 1;
      else ty += rng() < 0.5 ? -1 : 1;
      place('bush', tx, ty);
    }
    return true;
  };

  const anywhere = (): [number, number] => [
    randomInt(rng, 1, world.width - 2),
    randomInt(rng, 1, world.height - 2),
  ];
  /** A random tile on the path around the outside of a structure. */
  const alongside = ({ x, y, width, height }: Rect) => (): [number, number] => {
    const far = rng() < 0.5;
    return rng() < 0.5
      ? [randomInt(rng, x, x + width - 1), far ? y + height : y - 1]
      : [far ? x + width : x - 1, randomInt(rng, y, y + height - 1)];
  };

  for (const { tx, ty } of layout.clearings) place(rng() < 0.5 ? 'well' : 'campfire', tx, ty);

  for (const house of layout.buildings) {
    if (rng() < HOUSE_LAMP_CHANCE) {
      const { x, y, width, height } = house;
      const cornerOf = (): [number, number] => [
        rng() < 0.5 ? x - 1 : x + width,
        rng() < 0.5 ? y - 1 : y + height,
      ];
      scatter('lamp', 1, cornerOf);
    }
    if (rng() < HOUSE_CAN_CHANCE) scatter('trashCan', rng() < SECOND_CAN_CHANCE ? 2 : 1, alongside(house));
    if (rng() < HOUSE_CRATES_CHANCE) scatter('crate', randomInt(rng, ...HOUSE_CRATES), alongside(house));
  }

  for (const { x, y, width, height } of layout.lakes) {
    // The shore is uneven, so look anywhere in or just around the lake's bounds.
    const shore = (): [number, number] => [randomInt(rng, x - 1, x + width), randomInt(rng, y - 1, y + height)];
    scatter('bush', randomInt(rng, ...LAKESIDE_BUSHES), shore);
  }

  scatter('lamp', STRAY_LAMPS, anywhere);
  for (const { tx, ty } of lamps) {
    if (rng() < LAMP_CAN_CHANCE) {
      scatter('trashCan', 1, () => [tx + randomInt(rng, -1, 1), ty + randomInt(rng, -1, 1)]);
    }
  }
  for (let planted = 0, tries = 0; planted < BUSH_CLUMPS && tries < 300; tries++) {
    if (plantClump(...anywhere())) planted++;
  }
}

export function isBesideDoor(world: World, tx: number, ty: number): boolean {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => isClosedDoor(world.get(tx + dx, ty + dy)));
}

/**
 * Whether filling this tile could cut one side of it off from another. It can't if
 * the walkable tiles next to it all join up within the eight tiles around it.
 */
export function wouldBlockPath(world: World, tx: number, ty: number): boolean {
  // Clockwise from the top left, so that odd entries share an edge with the tile.
  const ring = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(([dx, dy]) => {
    const prop = world.propAt(tx + dx, ty + dy);
    return world.isDryLand(tx + dx, ty + dy) && !(prop && PROP_TYPES[prop.kind].solid);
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
