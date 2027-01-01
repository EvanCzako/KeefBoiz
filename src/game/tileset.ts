import { createRng, type Rng } from '../sim/rng';
import { isClosedDoor, isOpenDoor, isOutdoors, isWindow, MAX_HP, Tile, TILE_SIZE, type World } from '../sim/world';

// Placeholder tile art, drawn in code. Everything here is cosmetic: which look
// a tile gets depends only on its position and the map seed, never on game state
// that the simulation would have to know about.

const S = TILE_SIZE;
const FACE_HEIGHT = 6; // the front of a wall, visible when the tile below is open
const DAMAGE_STAGES = 3;
const DETAILS = 6; // random drawings of each style
const PATCH_SIZE = 5; // rough width, in tiles, of a patch of one style

const FLOOR = '#231d2b';
const FLOOR_SHADOW = '#17121d';
const OUTLINE = '#0f0b14';

/** Solid tiles, in tileset order. */
export const WALL_TILES = [
  Tile.Dirt,
  Tile.Stone,
  Tile.Bedrock,
  Tile.Brick,
  Tile.Window,
  Tile.Door,
  Tile.WoodWall,
  Tile.WoodWindow,
  Tile.InnerDoor,
  Tile.Steel,
  Tile.SteelWindow,
] as const;
type WallTile = (typeof WALL_TILES)[number];

interface Colors {
  top: string;
  light: string;
  dark: string;
  face: string;
  faceDark: string;
}

type DoorTile = typeof Tile.Door | typeof Tile.InnerDoor;
type PlainTile = Exclude<WallTile, DoorTile>;

export const PALETTE: Record<PlainTile, Colors> = {
  [Tile.Dirt]: { top: '#8a5a3c', light: '#b07c52', dark: '#6f4731', face: '#573627', faceDark: '#43291f' },
  [Tile.Stone]: { top: '#73788c', light: '#a2a8bd', dark: '#5b5f74', face: '#454859', faceDark: '#343645' },
  [Tile.Bedrock]: { top: '#4d3f78', light: '#7664ae', dark: '#3b2f5e', face: '#2c2347', faceDark: '#201935' },
  [Tile.Brick]: { top: '#a3483f', light: '#c96e5f', dark: '#7d332f', face: '#6b2a2a', faceDark: '#521f22' },
  [Tile.Window]: { top: '#a3483f', light: '#c8f0ff', dark: '#5fa8cc', face: '#7cc4e4', faceDark: '#4a86a8' },
  [Tile.WoodWall]: { top: '#a68a64', light: '#cfb58c', dark: '#7a6246', face: '#6e5840', faceDark: '#524130' },
  [Tile.WoodWindow]: { top: '#a68a64', light: '#c8f0ff', dark: '#5fa8cc', face: '#7cc4e4', faceDark: '#4a86a8' },
  [Tile.Steel]: { top: '#36424f', light: '#8ea6b8', dark: '#232c37', face: '#2a343f', faceDark: '#1b222b' },
  [Tile.SteelWindow]: { top: '#36424f', light: '#c8f0ff', dark: '#5fa8cc', face: '#7cc4e4', faceDark: '#4a86a8' },
};

interface DoorDesign {
  colors: Colors;
  frame: string;
  knob: string;
  front: 'planks' | 'banded' | 'glazed' | 'panels' | 'slats' | 'inset' | 'hazard' | 'hatch';
}

/**
 * Each building has one design of front door, and one for all its inner doors. Front
 * doors are sturdy, in strong colours. Inner doors are slimmer, in pale paint.
 */
const DOORS: Record<DoorTile, readonly DoorDesign[]> = {
  [Tile.Door]: [
    {
      colors: { top: '#c98d3f', light: '#e6b05c', dark: '#8a5a24', face: '#a06c2c', faceDark: '#7a501f' },
      frame: '#5c3a1c',
      knob: '#fff0a8',
      front: 'planks',
    },
    {
      colors: { top: '#6a4632', light: '#94664a', dark: '#442b1e', face: '#573828', faceDark: '#38231a' },
      frame: '#2c1d17',
      knob: '#c3cad6',
      front: 'banded',
    },
    {
      colors: { top: '#3d7d5a', light: '#66a981', dark: '#285439', face: '#32694b', faceDark: '#214a34' },
      frame: '#d9ceb0',
      knob: '#ffd76a',
      front: 'glazed',
    },
    {
      colors: { top: '#7f8c98', light: '#b9c6d0', dark: '#566270', face: '#67737f', faceDark: '#434d58' }, // steel
      frame: '#1b222b',
      knob: '#63e6b0',
      front: 'hazard',
    },
  ],
  [Tile.InnerDoor]: [
    {
      colors: { top: '#d3cbb8', light: '#efe9da', dark: '#a39b88', face: '#bdb49f', faceDark: '#8f8673' }, // cream
      frame: '#77705f',
      knob: '#4a3c34',
      front: 'panels',
    },
    {
      colors: { top: '#a7b9a3', light: '#cddbc7', dark: '#7c8f79', face: '#93a68f', faceDark: '#697b67' }, // sage
      frame: '#566554',
      knob: '#33382f',
      front: 'slats',
    },
    {
      colors: { top: '#d0aca4', light: '#efd3cb', dark: '#9d7a74', face: '#ba938b', faceDark: '#8a6862' }, // dusty pink
      frame: '#6b4c48',
      knob: '#f6e6b4',
      front: 'inset',
    },
    {
      colors: { top: '#8d9aa6', light: '#c6d2da', dark: '#616d7a', face: '#74808c', faceDark: '#4d5863' }, // steel
      frame: '#2a343f',
      knob: '#63e6b0',
      front: 'hatch',
    },
  ],
};
const DOOR_DESIGNS = 4; // of each kind
const FARM_DOORS = 3; // the last one, only for server farms

const isDoorTile = (tile: WallTile): tile is DoorTile => isClosedDoor(tile);

/** Which design the doors of one kind have in the building here. */
function doorDesign(world: World, tx: number, ty: number, seed: number, inner: boolean): number {
  if (world.serverFarmAt(tx, ty)) return FARM_DOORS;
  const building = world.buildingAt(tx, ty);
  return building ? hash(building.x, building.y, seed + (inner ? 3 : 2)) % FARM_DOORS : 0;
}

/** The main colour of a kind of door at a position, for bits that fly off it. */
export function doorColor(world: World, tx: number, ty: number, seed: number, tile: Tile): string {
  return DOORS[tile === Tile.InnerDoor ? tile : Tile.Door][doorDesign(world, tx, ty, seed, tile === Tile.InnerDoor)].colors.light;
}

/** The colors of the wall that a tile is part of. For windows, that's the wall around the glass. */
function wallColors(tile: PlainTile): Colors {
  if (tile === Tile.Window) return PALETTE[Tile.Brick];
  if (tile === Tile.WoodWindow) return PALETTE[Tile.WoodWall];
  if (tile === Tile.SteelWindow) return PALETTE[Tile.Steel];
  return PALETTE[tile];
}

/** Looks for each material. Repeats make a look more common. */
const STYLES = {
  [Tile.Dirt]: ['plain', 'plain', 'loam', 'pebbles', 'roots'],
  [Tile.Stone]: ['plain', 'plain', 'strata', 'moss'],
  [Tile.Bedrock]: ['plain', 'crystal'],
  [Tile.Brick]: ['brick', 'brick', 'worn'],
  [Tile.WoodWall]: ['planks', 'planks', 'weathered'],
  [Tile.Steel]: ['plates', 'plates', 'vents'],
  [Tile.SteelWindow]: ['window', 'sideWindow'],
  // Picked by which way the wall runs, not at random: see runsNorthSouth().
  [Tile.Window]: ['window', 'sideWindow'],
  [Tile.WoodWindow]: ['window', 'sideWindow'],
  // The same two for each of DOORS in turn
  [Tile.Door]: ['door', 'sideDoor', 'door', 'sideDoor', 'door', 'sideDoor', 'door', 'sideDoor'],
  [Tile.InnerDoor]: ['innerDoor', 'sideInnerDoor', 'innerDoor', 'sideInnerDoor', 'innerDoor', 'sideInnerDoor', 'innerDoor', 'sideInnerDoor'],
} as const satisfies Record<WallTile, readonly string[]>;
type Style = (typeof STYLES)[WallTile][number];

// Which sides of a wall are open.
const N = 1;
const E = 2;
const SOUTH = 4;
const W = 8;
const SIDES = 16;

/** Floors inside buildings, wherever `Tile.WoodFloor` is. Each building has one throughout, apart from its side rooms. */
const INDOOR_FLOORS = [
  drawWoodFloor,
  drawFlagstones,
  drawHerringbone,
  drawDarkBoards,
  drawTerracotta,
  drawCarpet,
  drawMosaic,
  drawMarble,
  // The rest are only for server farms.
  drawRaisedFloor,
  drawGrating,
  drawCircuitFloor,
];
const FARM_FLOORS = 3;
const HOUSE_FLOORS = INDOOR_FLOORS.length - FARM_FLOORS;

// Frame order: floors, indoor floors, open doors, then for every wall look each
// damage stage and each combination of open sides.
const FLOOR_VARIANTS = 8;
const INDOOR_VARIANTS = 4;
const FIRST_INDOOR = FLOOR_VARIANTS * 2; // x2: with and without a wall's shadow
const FIRST_OPEN_DOOR = FIRST_INDOOR + INDOOR_FLOORS.length * INDOOR_VARIANTS * 2;
const OPEN_DOORS = DOOR_DESIGNS * 8; // front or inner door, two directions, with and without shadow
const FIRST_PIER = FIRST_OPEN_DOOR + INDOOR_FLOORS.length * OPEN_DOORS;
const FIRST_WATER = FIRST_PIER + SIDES; // which sides have water beside them
const WATER_VARIANTS = 4;
export const WATER_PHASES = 4; // steps in the ripple animation
const FIRST_GRASS = FIRST_WATER + WATER_VARIANTS * WATER_PHASES * SIDES; // which sides have bare ground beside them
const GRASS_VARIANTS = 8;
const FIRST_PATH = FIRST_GRASS + GRASS_VARIANTS * 2 * SIDES; // x2: with and without shadow
const PATH_VARIANTS = 6;
const FIRST_SIDEWALK = FIRST_PATH + PATH_VARIANTS * 4 * SIDES; // x4: shadow or not, among grass or not
const SIDEWALK_VARIANTS = 6;
const FIRST_WALL = FIRST_SIDEWALK + SIDEWALK_VARIANTS * 2 * SIDES; // which sides have a kerb; x2: with and without shadow
const FRAMES_PER_LOOK = DAMAGE_STAGES * SIDES;

const firstFrame = {} as Record<WallTile, number>;
let frameCount = FIRST_WALL;
for (const tile of WALL_TILES) {
  firstFrame[tile] = frameCount;
  frameCount += STYLES[tile].length * DETAILS * FRAMES_PER_LOOK;
}

// Then overlays that blend one kind of rock into another. Harder rock reaches into
// softer rock, never the other way, so each boundary is only drawn once.
const ROCKS: readonly Tile[] = [Tile.Dirt, Tile.Stone, Tile.Bedrock]; // softest first
/** The rocks that reach into others. Each needs a map layer, as a tile can border more than one. */
export const BLENDING_ROCKS = [Tile.Stone, Tile.Bedrock] as const;
const BLEND_VARIANTS = 4;
const BLEND_SHAPES = 3 ** 4; // each side is open, has the harder rock, or neither
const FIRST_BLEND = frameCount;
frameCount += BLENDING_ROCKS.length * BLEND_VARIANTS * BLEND_SHAPES;

export const TILESET_FRAMES = frameCount;
const COLUMNS = 128; // enough that neither side is over 4096 px, the most that some devices can take
export const TILESET_WIDTH = COLUMNS * S;
export const TILESET_HEIGHT = Math.ceil(TILESET_FRAMES / COLUMNS) * S;

/** The tileset frame to show at a position, given the tile and its neighbours. */
export function tileFrame(world: World, tx: number, ty: number, seed: number, waterPhase = 0): number {
  const tile = world.get(tx, ty);
  const random = hash(tx, ty, seed);
  const shadow = world.isSolid(tx, ty - 1) ? 1 : 0;
  if (tile === Tile.Floor) return (random % FLOOR_VARIANTS) * 2 + shadow;
  if (tile === Tile.Grass) {
    const bare = sidesWhere(tx, ty, (x, y) => world.get(x, y) === Tile.Floor);
    return FIRST_GRASS + ((random % GRASS_VARIANTS) * 2 + shadow) * SIDES + bare;
  }
  if (tile === Tile.Path) {
    const edges = sidesWhere(tx, ty, (x, y) => world.get(x, y) === Tile.Floor || world.get(x, y) === Tile.Grass);
    const grass = sidesWhere(tx, ty, (x, y) => world.get(x, y) === Tile.Grass);
    const grassy = grass !== 0 && grass === edges ? 1 : 0;
    return FIRST_PATH + ((random % PATH_VARIANTS) * 4 + grassy * 2 + shadow) * SIDES + edges;
  }
  if (tile === Tile.Sidewalk) {
    const kerbs = sidesWhere(tx, ty, (x, y) => isOutdoors(world.get(x, y)) && world.get(x, y) !== Tile.Sidewalk);
    return FIRST_SIDEWALK + ((random % SIDEWALK_VARIANTS) * 2 + shadow) * SIDES + kerbs;
  }
  if (tile === Tile.WoodFloor) {
    return FIRST_INDOOR + (indoorFloor(world, tx, ty, seed) * INDOOR_VARIANTS + (random % INDOOR_VARIANTS)) * 2 + shadow;
  }
  if (tile === Tile.Pier) return FIRST_PIER + sidesWhere(tx, ty, (x, y) => world.get(x, y) === Tile.Water);
  if (tile === Tile.Water) {
    const shore = sidesWhere(tx, ty, (x, y) => world.get(x, y) !== Tile.Water && world.get(x, y) !== Tile.Pier);
    const phase = (waterPhase + (random >>> 8)) % WATER_PHASES;
    return FIRST_WATER + ((random % WATER_VARIANTS) * WATER_PHASES + phase) * SIDES + shore;
  }

  // Steel doors are drawn as another design of front door.
  const art = tile === Tile.SteelDoor ? Tile.Door : (tile as WallTile);
  const isInner = tile === Tile.InnerDoor || tile === Tile.InnerDoorOpen;
  const side = (isInner ? leadsSideways(world, tx, ty) : runsNorthSouth(world, tx, ty)) ? 1 : 0;
  const design = isOpenDoor(tile) || isClosedDoor(tile) ? doorDesign(world, tx, ty, seed, isInner) : 0;
  if (isOpenDoor(tile)) {
    const door = design * 8 + (isInner ? 4 : 0) + side * 2 + shadow;
    return FIRST_OPEN_DOOR + indoorFloor(world, tx, ty, seed) * OPEN_DOORS + door;
  }

  const directional = isWindow(tile) || isClosedDoor(tile);
  const style = directional ? design * 2 + side : patch(tx, ty, seed + tile) % STYLES[art].length;
  const look = style * DETAILS + (random % DETAILS);
  const health = MAX_HP[tile] === 0 ? 1 : world.getHp(tx, ty) / MAX_HP[tile];
  const stage = health === 1 ? 0 : health > 0.5 ? 1 : 2;
  const open = sidesWhere(tx, ty, (x, y) => !world.isSolid(x, y));
  return firstFrame[art] + look * FRAMES_PER_LOOK + stage * SIDES + open;
}

/** Which of INDOOR_FLOORS is here. Side rooms never have the same as the rest of their building. */
function indoorFloor(world: World, tx: number, ty: number, seed: number): number {
  const building = world.buildingAt(tx, ty);
  if (!building) return 0;
  const [first, count] = world.serverFarmAt(tx, ty) ? [HOUSE_FLOORS, FARM_FLOORS] : [0, HOUSE_FLOORS];
  const main = hash(building.x, building.y, seed) % count;
  const room = world.roomAt(tx, ty);
  if (!room) return first + main;
  return first + ((main + 1 + (hash(room.x, room.y, seed + 1) % (count - 1))) % count);
}

/** Whether the floor here is plain enough for a rug to look right on it. */
export function suitsRug(world: World, tx: number, ty: number, seed: number): boolean {
  const floor = INDOOR_FLOORS[indoorFloor(world, tx, ty, seed)];
  return floor !== drawCarpet && floor !== drawMosaic;
}

/** The overlay for `rock` reaching into this tile from its neighbours, or -1 for none. */
export function blendFrame(world: World, tx: number, ty: number, seed: number, rock: (typeof BLENDING_ROCKS)[number]): number {
  const hardness = ROCKS.indexOf(world.get(tx, ty));
  if (hardness < 0 || hardness >= ROCKS.indexOf(rock)) return -1;
  const reaching = sidesWhere(tx, ty, (x, y) => world.get(x, y) === rock);
  if (reaching === 0) return -1;
  const open = sidesWhere(tx, ty, (x, y) => !world.isSolid(x, y));
  const variant = hash(tx, ty, seed + rock) % BLEND_VARIANTS;
  const first = FIRST_BLEND + (BLENDING_ROCKS.indexOf(rock) * BLEND_VARIANTS + variant) * BLEND_SHAPES;
  return first + blendShape(reaching, open);
}

/** Numbers the combinations of sides. No side can be in both. */
function blendShape(reaching: number, open: number): number {
  return [N, E, SOUTH, W].reduce((shape, side) => shape * 3 + (reaching & side ? 1 : open & side ? 2 : 0), 0);
}

/** Which of a tile's four neighbours pass a test, as N | E | SOUTH | W flags. */
function sidesWhere(tx: number, ty: number, test: (tx: number, ty: number) => boolean): number {
  return (
    (test(tx, ty - 1) ? N : 0) |
    (test(tx + 1, ty) ? E : 0) |
    (test(tx, ty + 1) ? SOUTH : 0) |
    (test(tx - 1, ty) ? W : 0)
  );
}

/**
 * Whether a door or window is in a building's left or right wall. Those have open
 * ground beside them. Broken walls leave wood floor, so this holds up under damage.
 */
function runsNorthSouth(world: World, tx: number, ty: number): boolean {
  return isOutdoors(world.get(tx - 1, ty)) || isOutdoors(world.get(tx + 1, ty));
}

/** Whether an inner door has its room to the left or right, rather than above or below. */
function leadsSideways(world: World, tx: number, ty: number): boolean {
  return world.roomAt(tx - 1, ty) !== undefined || world.roomAt(tx + 1, ty) !== undefined;
}

/** Scrambles a position into an unsigned 32-bit number. */
export function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ Math.imul(seed, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * A random number shared by a blob of neighbouring tiles. Each grid cell holds one
 * randomly placed point, and a tile belongs to whichever point is nearest.
 */
function patch(tx: number, ty: number, seed: number): number {
  const cellX = Math.floor(tx / PATCH_SIZE);
  const cellY = Math.floor(ty / PATCH_SIZE);
  let nearest = 0;
  let bestDistance = Infinity;
  for (let cy = cellY - 1; cy <= cellY + 1; cy++) {
    for (let cx = cellX - 1; cx <= cellX + 1; cx++) {
      const h = hash(cx, cy, seed);
      const px = (cx + (h & 0xff) / 256) * PATCH_SIZE;
      const py = (cy + ((h >>> 8) & 0xff) / 256) * PATCH_SIZE;
      const distance = (tx - px) ** 2 + (ty - py) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = h >>> 16;
      }
    }
  }
  return nearest;
}

/** Fills a rectangle in tile coordinates, clipped to the tile. */
type Fill = (color: string, x: number, y: number, width?: number, height?: number) => void;

export function drawTileset(ctx: CanvasRenderingContext2D): void {
  const at = (frame: number): Fill => {
    const ox = (frame % COLUMNS) * S;
    const oy = Math.floor(frame / COLUMNS) * S;
    return (color, x, y, width = 1, height = 1) => {
      const left = Math.max(0, x);
      const top = Math.max(0, y);
      const right = Math.min(S, x + width);
      const bottom = Math.min(S, y + height);
      if (right <= left || bottom <= top) return;
      ctx.fillStyle = color;
      ctx.fillRect(ox + left, oy + top, right - left, bottom - top);
    };
  };

  for (const shadow of [0, 1]) {
    for (let i = 0; i < FLOOR_VARIANTS; i++) drawFloor(at(i * 2 + shadow), i, shadow === 1);
    INDOOR_FLOORS.forEach((drawIndoors, style) => {
      for (let i = 0; i < INDOOR_VARIANTS; i++) {
        drawIndoors(at(FIRST_INDOOR + (style * INDOOR_VARIANTS + i) * 2 + shadow), i, shadow === 1);
      }
      [DOORS[Tile.Door], DOORS[Tile.InnerDoor]].forEach((designs, inner) =>
        designs.forEach((design, d) => {
          const door = FIRST_OPEN_DOOR + style * OPEN_DOORS + d * 8 + inner * 4 + shadow;
          drawIndoors(at(door), 0, shadow === 1);
          drawOpenDoor(at(door), design);
          drawIndoors(at(door + 2), 0, shadow === 1);
          drawOpenSideDoor(at(door + 2), design);
        }),
      );
    });
  }

  for (let sides = 0; sides < SIDES; sides++) {
    drawPier(at(FIRST_PIER + sides), sides);
    for (let i = 0; i < GRASS_VARIANTS * 2; i++) {
      drawGrass(at(FIRST_GRASS + i * SIDES + sides), i >> 1, i % 2 === 1, sides);
    }
    for (let i = 0; i < PATH_VARIANTS * 4; i++) {
      drawPath(at(FIRST_PATH + i * SIDES + sides), i >> 2, i % 2 === 1, sides, (i & 2) !== 0);
    }
    for (let i = 0; i < SIDEWALK_VARIANTS * 2; i++) {
      drawSidewalk(at(FIRST_SIDEWALK + i * SIDES + sides), i >> 1, i % 2 === 1, sides);
    }
    for (let i = 0; i < WATER_VARIANTS * WATER_PHASES; i++) {
      const variant = Math.floor(i / WATER_PHASES);
      drawWater(at(FIRST_WATER + i * SIDES + sides), variant, i % WATER_PHASES, sides);
    }
  }

  BLENDING_ROCKS.forEach((rock, r) => {
    for (let variant = 0; variant < BLEND_VARIANTS; variant++) {
      const first = FIRST_BLEND + (r * BLEND_VARIANTS + variant) * BLEND_SHAPES;
      for (let reaching = 1; reaching < SIDES; reaching++) {
        for (let open = 0; open < SIDES; open++) {
          if (reaching & open) continue;
          drawBlend(at(first + blendShape(reaching, open)), PALETTE[rock], 200 + r * 10 + variant, reaching, open);
        }
      }
    }
  });

  for (const tile of WALL_TILES) {
    STYLES[tile].forEach((_, styleIndex) => {
      for (let detail = 0; detail < DETAILS; detail++) {
        const look = styleIndex * DETAILS + detail;
        for (let stage = 0; stage < DAMAGE_STAGES; stage++) {
          for (let open = 0; open < SIDES; open++) {
            const frame = firstFrame[tile] + look * FRAMES_PER_LOOK + stage * SIDES + open;
            drawWall(at(frame), tile, styleIndex, tile * 1000 + look, stage, open);
          }
        }
      }
    });
  }
}

/**
 * Repaints a finished tileset for daytime. The ground is drawn very dark, to suit the
 * night, so it gets lighter, warmer and more colourful. Walls are bright enough
 * already, apart from any ground showing around their edges.
 */
export function paintDayTileset(ctx: CanvasRenderingContext2D, night: HTMLCanvasElement): void {
  ctx.drawImage(night, 0, 0);
  const image = ctx.getImageData(0, 0, night.width, night.height);
  // Colours repeat a lot, so work each one out once. Packed as RGB, one map per kind of ground.
  const lifted = [new Map<number, number>(), new Map<number, number>()];
  const pack = (hex: string) => parseInt(hex.slice(1), 16);
  const [outline, floor, floorShadow] = [OUTLINE, FLOOR, FLOOR_SHADOW].map(pack);
  for (let y = 0; y < night.height; y++) {
    for (let x = 0; x < night.width; x++) {
      const frame = Math.floor(y / S) * COLUMNS + Math.floor(x / S);
      const i = (y * night.width + x) * 4;
      const color = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
      const isGround = frame < FIRST_WALL ? color !== outline : color === floor || color === floorShadow;
      if (!isGround) continue;
      const indoors = frame >= FIRST_INDOOR && frame < FIRST_PIER ? 1 : 0;
      let day = lifted[indoors].get(color);
      if (day === undefined) {
        day = sunlit(color, indoors ? 0.8 : 0.58);
        lifted[indoors].set(color, day);
      }
      image.data[i] = day >> 16;
      image.data[i + 1] = (day >> 8) & 255;
      image.data[i + 2] = day & 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** Lower `gamma` brightens dark colours more. */
function sunlit(color: number, gamma: number): number {
  const warmth = [1.1, 1.04, 0.86];
  const channels = [color >> 16, (color >> 8) & 255, color & 255].map((c, i) => 255 * (c / 255) ** gamma * warmth[i]);
  const grey = channels[0] * 0.3 + channels[1] * 0.59 + channels[2] * 0.11;
  const [r, g, b] = channels.map((c) => Math.max(0, Math.min(255, Math.round(grey + (c - grey) * 1.35))));
  return (r << 16) | (g << 8) | b;
}

const int = (rng: Rng, max: number) => Math.floor(rng() * max);

function speckle(fill: Fill, rng: Rng, color: string, count: number): void {
  for (let i = 0; i < count; i++) fill(color, int(rng, S), int(rng, S), rng() < 0.4 ? 2 : 1);
}

function drawFloor(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 1);
  fill(FLOOR, 0, 0, S, S);
  speckle(fill, rng, '#2b2435', 6);
  speckle(fill, rng, '#1d1824', 5);
  if (variant === 0) {
    for (let i = 0; i < 3; i++) {
      const x = 2 + int(rng, 11);
      const y = 5 + int(rng, 8);
      fill('#1a1521', x, y + 1, 3, 1);
      fill('#3a3246', x, y, 2, 1);
    }
  } else if (variant === 1) {
    drawCrack(fill, rng, '#18131f', 9);
  }
  if (shadow) fill(FLOOR_SHADOW, 0, 0, S, 3);
}

/** `bare` is the sides with cave floor beside them, where the grass gets ragged. */
function drawGrass(fill: Fill, variant: number, shadow: boolean, bare: number): void {
  const rng = createRng(variant + 120);
  fill('#2b4230', 0, 0, S, S);
  for (let i = 0; i < 4; i++) fill('#27392c', int(rng, 13), int(rng, 14), 3 + int(rng, 4), 2);
  // Tufts: a few blades, taller in the middle
  for (let i = 0; i < 5; i++) {
    const x = 1 + int(rng, 12);
    const y = 3 + int(rng, 11);
    fill('#3b5a3c', x, y, 1, 2);
    fill('#4a6e45', x + 1, y - 1, 1, 3);
    fill('#3b5a3c', x + 2, y, 1, 2);
  }
  if (variant < 2) {
    // Flowers
    for (let i = 0; i < 3; i++) {
      const x = 2 + int(rng, 11);
      const y = 2 + int(rng, 11);
      fill('#4a6e45', x, y + 1, 1, 2);
      fill(variant === 0 ? '#e6d36a' : '#c9b6e8', x, y);
    }
  }
  if (shadow) fill('#1c2c22', 0, 0, S, 3);

  fray(fill, rng, bare, FLOOR, '#22332a', '#2f4a33');
}

/** Packed earth and gravel. `edges` is the sides where it gives way to grass or cave floor. */
function drawPath(fill: Fill, variant: number, shadow: boolean, edges: number, grassy: boolean): void {
  const rng = createRng(variant + 160);
  fill('#4d433f', 0, 0, S, S);
  for (let i = 0; i < 4; i++) fill('#453b38', int(rng, 13), int(rng, 14), 3 + int(rng, 5), 1 + int(rng, 2));
  speckle(fill, rng, '#5c504a', 7);
  speckle(fill, rng, '#3b322f', 5);
  for (let i = int(rng, 3); i > 0; i--) {
    const x = 2 + int(rng, 11);
    const y = 2 + int(rng, 11);
    fill('#362d2b', x, y + 1, 3, 1);
    fill('#75685f', x, y, 2, 1);
  }
  if (shadow) fill('#322a28', 0, 0, S, 3);
  if (grassy) fray(fill, rng, edges, '#2b4230', '#3a332f', '#3b5a3c');
  else fray(fill, rng, edges, FLOOR, '#3a322f', '#453b38');
}

/** Square paving slabs, with a raised kerb along some sides. */
function drawSidewalk(fill: Fill, variant: number, shadow: boolean, kerbs: number): void {
  const rng = createRng(variant + 340);
  const half = S / 2;
  for (const y of [0, half]) {
    for (const x of [0, half]) {
      fill(['#55566a', '#5a5b6e', '#505164', '#575869'][int(rng, 4)], x, y, half, half);
      fill('#666880', x, y, half - 1, 1); // lit edges
      fill('#5f6177', x, y, 1, half - 1);
      fill('#3e3f4e', x, y + half - 1, half, 1); // gaps between them
      fill('#3e3f4e', x + half - 1, y, 1, half);
    }
  }
  speckle(fill, rng, '#4a4b5c', 5);
  if (variant < 2) {
    // A crack
    let x = 3 + int(rng, 8);
    for (let y = 2 + int(rng, 3); y < 12; y++) {
      fill('#3a3b49', x, y, 1, 1);
      if (rng() < 0.5) x += rng() < 0.5 ? -1 : 1;
    }
  } else if (variant === 2) {
    fill('#4f6a4c', half - 1, 3 + int(rng, 8), 1, 2); // moss in a gap
    fill('#4f6a4c', 2 + int(rng, 9), half - 1, 3, 1);
  }
  if (shadow) fill('#33343f', 0, 0, S, 3);
  const [top, face] = ['#84879c', '#2c2c38'];
  if (kerbs & N) fill(top, 0, 0, S, 2);
  if (kerbs & W) fill(top, 0, 0, 2, S);
  if (kerbs & E) fill(top, S - 2, 0, 2, S);
  if (kerbs & SOUTH) {
    fill(top, 0, S - 4, S, 2);
    fill(face, 0, S - 2, S, 2);
  }
}

/** Bites unevenly into some sides of a tile, leaving a rim, and a few loose bits beyond it. */
function fray(fill: Fill, rng: Rng, sides: number, background: string, rim: string, loose: string): void {
  for (const [side, across] of [[N, true], [SOUTH, true], [W, false], [E, false]] as const) {
    if (!(sides & side)) continue;
    const far = side === SOUTH || side === E;
    let depth = 1 + int(rng, 3);
    for (let i = 0; i < S; i++) {
      if (rng() < 0.5) depth = Math.max(1, Math.min(4, depth + (rng() < 0.5 ? -1 : 1)));
      const put = (color: string, from: number, length: number) => {
        const start = far ? S - from - length : from;
        if (across) fill(color, i, start, 1, length);
        else fill(color, start, i, length, 1);
      };
      put(background, 0, depth);
      put(rim, depth, 1);
      if (rng() < 0.12) put(loose, int(rng, depth), 1);
    }
  }
}

function drawWoodFloor(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 50);
  for (let y = 0; y < S; y += 4) {
    fill(['#4a3428', '#4e372a', '#463125'][int(rng, 3)], 0, y, S, 4);
    fill('#3a281f', 0, y + 3, S, 1);
    fill('#3a281f', int(rng, S), y, 1, 3); // a joint between planks
    fill('#563d2f', int(rng, 12), y + 1, 3, 1); // grain
  }
  if (shadow) fill('#2c1e18', 0, 0, S, 3);
}

/** Pale panels over a gap full of cables. Some have holes for the cold air to come up through. */
function drawRaisedFloor(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 400);
  fill('#4b5865', 0, 0, S, S);
  fill('#5c6b79', 0, 0, S - 1, 1); // lit edges
  fill('#5c6b79', 0, 0, 1, S - 1);
  fill('#2b343e', 0, S - 1, S, 1); // the gaps
  fill('#2b343e', S - 1, 0, 1, S);
  speckle(fill, rng, '#45515d', 6);
  for (const [x, y] of [[2, 2], [S - 4, 2], [2, S - 4], [S - 4, S - 4]]) fill('#36414c', x, y); // screws
  if (variant === 0) {
    for (let y = 4; y < 12; y += 2) for (let x = 4; x < 12; x += 2) fill('#1f6f80', x, y);
  }
  if (shadow) fill('#2a323b', 0, 0, S, 3);
}

/** Dark metal grating with something faintly lit beneath. */
function drawGrating(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 410);
  fill('#161d25', 0, 0, S, S);
  for (let i = 0; i < 3; i++) fill('#1c4650', int(rng, 10), 1 + int(rng, 4) * 4, 4 + int(rng, 5), 2); // cables below
  for (let i = 0; i < S; i += 4) {
    fill('#33404c', 0, i + 3, S, 1);
    fill('#3d4b58', i + 3, 0, 1, S);
  }
  fill('#52626f', S - 1, 0, 1, S); // where one sheet meets the next
  fill('#52626f', 0, S - 1, S, 1);
  if (shadow) fill('#0f141a', 0, 0, S, 3);
}

/** Smooth, dark blue, with glowing lines like a circuit board's. */
function drawCircuitFloor(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 420);
  fill('#1f2b3d', 0, 0, S, S);
  speckle(fill, rng, '#243247', 7);
  const [line, pad] = ['#2b6a80', '#4fb0c2'];
  // They all cross the edges at the same place, so that they join up.
  fill(line, 0, 8, S, 1);
  if (variant % 2 === 0) fill(line, 8, 0, 1, S);
  if (variant === 1) {
    fill(line, 11, 4, 1, 4);
    fill(pad, 10, 3, 2, 2);
  } else if (variant === 2) fill(pad, 7, 7, 3, 3);
  else if (variant === 3) {
    fill(line, 4, 9, 1, 4);
    fill(pad, 4, 12, 2, 2);
  }
  if (shadow) fill('#131b27', 0, 0, S, 3);
}

/** Uneven slabs of grey stone. */
function drawFlagstones(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 60);
  fill('#2b2d36', 0, 0, S, S); // the gaps, along the right and bottom of each slab
  const split = [7, 9, 6, 10][variant];
  for (const [y, height, x] of [[0, 8, split], [8, 8, S - split]]) {
    for (const [left, width] of [[0, x], [x, S - x]]) {
      fill(['#474b57', '#4d515d', '#41454f'][int(rng, 3)], left, y, width - 1, height - 1);
      fill('#575c69', left, y, width - 2, 1);
      fill('#3b3e48', left + 1 + int(rng, 3), y + 2 + int(rng, 4), 2, 1);
    }
  }
  if (shadow) fill('#22232b', 0, 0, S, 3);
}

/** Short blocks of wood laid in zigzags. */
function drawHerringbone(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 70);
  for (let v = 0; v < 4; v++) {
    for (let u = 0; u < 4; u++) {
      const x = u * 4;
      const y = v * 4;
      // Each block covers two cells: 0 and 1 are the ends of one lying across, 3 and 2 of one going down.
      const part = (u - v + 4) % 4;
      const across = part < 2;
      fill(across ? '#65452d' : '#573a27', x, y, 4, 4);
      fill(across ? '#755236' : '#64442d', x, y, across ? 4 : 1, across ? 1 : 4);
      fill('#3a2619', across ? x : x + 3, across ? y + 3 : y, across ? 4 : 1, across ? 1 : 4);
      if (part === 1) fill('#3a2619', x + 3, y, 1, 4);
      if (part === 2) fill('#3a2619', x, y + 3, 4, 1);
      if (rng() < 0.2) fill('#4c3222', x + 1, y + 1, across ? 2 : 1, across ? 1 : 2);
    }
  }
  if (shadow) fill('#2b1c13', 0, 0, S, 3);
}

/** Wide, nearly black boards running up the screen. */
function drawDarkBoards(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 75);
  for (const [x, width] of [[0, 8], [8, 8]]) {
    fill(['#33272b', '#382b2e', '#2f2428'][int(rng, 3)], x, 0, width, S);
    fill('#45363a', x, 0, 1, S);
    fill('#1d1518', x + width - 1, 0, 1, S);
    for (let i = 0; i < 3; i++) fill('#281e22', x + 2 + int(rng, 4), int(rng, 11), 1, 3 + int(rng, 4)); // grain
    if (rng() < 0.4) {
      const y = 2 + int(rng, 12);
      fill('#1d1518', x, y, width, 1); // a joint, with nails
      fill('#5c4a4d', x + 2, y - 1);
      fill('#5c4a4d', x + 5, y - 1);
    }
  }
  if (shadow) fill('#161013', 0, 0, S, 3);
}

/** Square clay tiles. */
function drawTerracotta(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 80);
  fill('#43302b', 0, 0, S, S); // the gaps
  for (const y of [0, 8]) {
    for (const x of [0, 8]) {
      fill(['#7f4a36', '#874f39', '#764333'][int(rng, 3)], x, y, 7, 7);
      fill('#955c43', x, y, 6, 1);
      fill('#6a3c2e', x, y + 6, 7, 1);
      if (rng() < 0.35) fill('#6a3c2e', x + 1 + int(rng, 4), y + 2 + int(rng, 3), 2, 1);
    }
  }
  if (shadow) fill('#33211d', 0, 0, S, 3);
}

/** Deep red carpet with a woven diamond pattern. */
function drawCarpet(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 90);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const fromCentre = Math.abs(x - 7.5) + Math.abs(y - 7.5);
      const line = fromCentre === 8;
      const heart = fromCentre <= 2;
      fill(line ? '#94703f' : heart ? '#a5814a' : (x + y) % 2 === 0 ? '#5e2734' : '#55222f', x, y);
    }
  }
  for (let i = 0; i < 3; i++) fill('#4a1d29', int(rng, 14), int(rng, 14), 2, 1); // worn spots
  if (shadow) fill('#32131c', 0, 0, S, 3);
}

/** Tiny tiles in mixed blues and greens. */
function drawMosaic(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 95);
  fill('#1c2a33', 0, 0, S, S);
  for (let y = 0; y < S; y += 4) {
    for (let x = 0; x < S; x += 4) {
      const color = ['#2f5563', '#35606a', '#2b4b5e', '#3d6f70', '#2f5563', '#6d8f86'][int(rng, 6)];
      fill(color, x, y, 3, 3);
    }
  }
  if (shadow) fill('#14202a', 0, 0, S, 3);
}

/** Big pale polished slabs with veins. */
function drawMarble(fill: Fill, variant: number, shadow: boolean): void {
  const rng = createRng(variant + 98);
  fill(['#7d7a80', '#827f85', '#78757c', '#7f7c84'][variant], 0, 0, S, S);
  for (let i = 0; i < 2; i++) {
    let y = 1 + int(rng, 12);
    const slope = rng() < 0.5 ? -1 : 1;
    for (let x = int(rng, 5); x < 9 + int(rng, 7); x++) {
      if (rng() < 0.5) y += slope;
      fill('#66636c', x, y);
      if (rng() < 0.3) fill('#918e95', x, y + 1);
    }
  }
  fill('#96939a', 0, 0, S - 1, 1);
  fill('#96939a', 0, 0, 1, S - 1);
  fill('#55525b', S - 1, 0, 1, S);
  fill('#55525b', 0, S - 1, S, 1);
  if (shadow) fill('#45434b', 0, 0, S, 3);
}

/** `shore` is the sides with land beside them. Water sits lower than the ground. */
function drawWater(fill: Fill, variant: number, phase: number, shore: number): void {
  const rng = createRng(variant + 80);
  fill('#1d4a68', 0, 0, S, S);
  for (let i = 0; i < 4; i++) fill('#1a415d', int(rng, 13) - 1, int(rng, 15), 4 + int(rng, 4), 1 + int(rng, 2));
  // Ripples drift sideways and stay inside the tile, so they never get cut off.
  for (let i = 0; i < 2; i++) {
    const x = 1 + int(rng, 7);
    const y = 2 + i * 7 + int(rng, 5);
    const drift = [0, 1, 2, 1][(phase + i * 2) % WATER_PHASES];
    fill('#2f6d8f', x + drift, y, 5, 1);
    if (phase !== i) fill('#6fb3cc', x + drift + 1, y, 2, 1);
  }

  const foam = phase % 2 === 0 ? '#4d92ad' : '#417f9b';
  // Broken foam washes out from the shore and back.
  const reach = [0, 1, 2, 1][phase];
  const wash = (side: number, place: (along: number, out: number) => void) => {
    if (!(shore & side)) return;
    for (let out = 1; out <= reach; out++) {
      for (let along = 0; along < S; along++) if ((along + out * 3 + variant * 2) % 5 < 3 - out) place(along, out);
    }
  };
  wash(N, (i, out) => fill('#3b7d9a', i, 4 + out));
  wash(W, (i, out) => fill('#3b7d9a', 1 + out, i));
  wash(E, (i, out) => fill('#3b7d9a', S - 2 - out, i));
  wash(SOUTH, (i, out) => fill('#3b7d9a', i, S - 2 - out));
  if (shore & N) {
    fill('#3a2f42', 0, 0, S, 3); // the bank
    fill(OUTLINE, 0, 3, S, 1);
    fill(foam, 0, 4, S, 1);
  }
  if (shore & W) {
    fill(OUTLINE, 0, 0, 1, S);
    fill(foam, 1, shore & N ? 4 : 0, 1, S);
  }
  if (shore & E) {
    fill(OUTLINE, S - 1, 0, 1, S);
    fill(foam, S - 2, shore & N ? 4 : 0, 1, S);
  }
  if (shore & SOUTH) {
    fill(foam, 0, S - 2, S, 1);
    fill(OUTLINE, 0, S - 1, S, 1);
  }
  roundCorners(fill, shore, FLOOR, FLOOR);
}

/** `water` is the sides with water beside them. */
function drawPier(fill: Fill, water: number): void {
  fill('#7d5a3c', 0, 0, S, S);
  for (let y = 0; y < S; y += 4) {
    fill('#93704c', 0, y, S, 1);
    fill('#553a28', 0, y + 3, S, 1);
  }
  for (const x of [3, 12]) for (let y = 1; y < S; y += 4) fill('#3f2b1f', x, y); // nails
  if (water & N) fill(OUTLINE, 0, 0, S, 1);
  if (water & W) fill(OUTLINE, 0, 0, 1, S);
  if (water & E) fill(OUTLINE, S - 1, 0, 1, S);
  if (water & SOUTH) {
    fill('#143448', 0, S - 4, S, 4); // shadow on the water, and the posts
    fill(OUTLINE, 0, S - 5, S, 1);
    fill('#553a28', 1, S - 4, 2, 3);
    fill('#553a28', S - 3, S - 4, 2, 3);
  }
}

// Open doors are drawn over an indoor floor, and are outlined and lit like walls. The walls either side of the
// doorway draw their own edges, so the doorway itself needs none.

/** Swung back against the left of the doorway, so seen edge-on. */
function drawOpenDoor(fill: Fill, { colors }: DoorDesign): void {
  const topHeight = S - FACE_HEIGHT;
  fill(OUTLINE, 0, 0, 5, S);
  fill(colors.top, 0, 1, 4, topHeight - 1);
  fill(colors.light, 0, 1, 4, 1);
  fill(colors.light, 0, 1, 1, topHeight - 1);
  fill(colors.light, 0, topHeight - 1, 4, 1);
  fill(colors.face, 0, topHeight, 4, FACE_HEIGHT - 1);
}

/** Swung back against the top of the doorway, so its front is visible. */
function drawOpenSideDoor(fill: Fill, design: DoorDesign): void {
  const { colors } = design;
  fill(OUTLINE, 0, 0, S, 9);
  fill(colors.top, 1, 0, S - 2, 2);
  fill(colors.light, 1, 2, S - 2, 1);
  fill(colors.face, 1, 3, S - 2, FACE_HEIGHT - 1);
  drawDoorFront(fill, design, 3, FACE_HEIGHT - 1);
  fill('rgba(0, 0, 0, 0.4)', 0, 9, S, 3); // its shadow on the floor
}

/** The pattern and knob on the front of a door, between the frame at either end. */
function drawDoorFront(fill: Fill, { colors, knob, front }: DoorDesign, y: number, height: number): void {
  const panel = (x: number, width: number) => {
    fill(colors.faceDark, x, y + 1, width, height - 2);
    fill(colors.top, x + 1, y + 2, width - 1, height - 3);
  };
  switch (front) {
    case 'planks':
      for (const x of [5, 10]) fill(colors.faceDark, x, y, 1, height);
      break;
    case 'banded': // planks held together with iron
      for (const x of [5, 8]) fill(colors.faceDark, x, y, 1, height);
      fill('#7d8696', 2, y + 1, 9, 1);
      fill('#5a6270', 2, y + height - 2, 9, 1);
      break;
    case 'glazed': // with a little window
      fill(colors.faceDark, 4, y, 6, height - 1);
      fill('#8fd0ea', 5, y, 4, height - 2);
      fill('#dff6ff', 5, y, 2, 1);
      break;
    case 'panels':
      panel(3, 3);
      panel(7, 3);
      break;
    case 'slats':
      for (let slat = y + 1; slat < y + height - 1; slat += 2) fill(colors.faceDark, 3, slat, 7, 1);
      break;
    case 'inset': // one wide panel
      panel(3, 7);
      break;
    case 'hazard': // warning stripes
      for (let x = 2; x < 11; x++) for (let i = 0; i < height - 2; i++) fill((x + i) % 4 < 2 ? '#e0b030' : '#2a2a30', x, y + 1 + i);
      break;
    case 'hatch':
      panel(3, 7);
      fill('#4fd8e8', 4, y + 1, 5, 1);
      break;
  }
  fill(knob, 12, y + 2, 2, 2);
}

function drawWall(
  fill: Fill,
  tile: WallTile,
  styleIndex: number,
  seed: number,
  stage: number,
  open: number,
): void {
  const style: Style = STYLES[tile][styleIndex];
  const topHeight = open & SOUTH ? S - FACE_HEIGHT : S;
  let edges: Colors;
  if (isDoorTile(tile)) {
    const design = DOORS[tile][styleIndex >> 1];
    edges = design.colors;
    fill(edges.top, 0, 0, S, S);
    drawDoor(fill, style, design, topHeight, (open & SOUTH) !== 0);
  } else {
    const colors = PALETTE[tile];
    edges = wallColors(tile);
    fill(colors.top, 0, 0, S, S);
    drawStyle(fill, style, colors, edges, createRng(seed), topHeight);
    if (open & SOUTH) drawFace(fill, tile, style, colors, createRng(seed + 1), topHeight);
  }

  const crackRng = createRng(seed + 2);
  for (let i = 0; i < stage * 3; i++) drawCrack(fill, crackRng, '#17121c', 7);

  drawEdges(fill, tile, edges, createRng(seed + 3), open, topHeight);
}

/** A closed door from above, and its front if `showFront`. */
function drawDoor(fill: Fill, style: Style, design: DoorDesign, height: number, showFront: boolean): void {
  const { colors, frame, knob, front } = design;
  const isSide = style === 'sideDoor' || style === 'sideInnerDoor';
  switch (style) {
    case 'door': // grain running along the wall
      fill(colors.dark, 0, 4, S, 1);
      fill(colors.dark, 0, 7, S, 1);
      if (front === 'banded') for (const x of [4, 10]) fill('#7d8696', x, 0, 2, height);
      break;
    case 'sideDoor':
      fill(colors.dark, 5, 0, 1, height);
      fill(colors.dark, 10, 0, 1, height);
      if (front === 'banded') for (const y of [4, height - 5]) fill('#7d8696', 0, y, S, 1);
      fill(knob, 3, height - 6, 1, 2); // a handle on each side
      fill(knob, 12, height - 6, 1, 2);
      break;
    case 'innerDoor': // slimmer than a front door, with a sill beside it
      fill(colors.dark, 0, 0, S, 3);
      fill(colors.light, 2, 3, S - 4, 1);
      break;
    case 'sideInnerDoor': // and here on both sides
      fill(colors.dark, 0, 0, 4, height);
      fill(colors.dark, S - 4, 0, 4, height);
      fill(colors.light, 4, 2, 1, height - 4);
      fill(knob, 3, height - 6, 1, 2);
      fill(knob, S - 4, height - 6, 1, 2);
      break;
  }
  if (showFront) {
    fill(colors.face, 0, height, S, FACE_HEIGHT);
    if (!isSide) drawDoorFront(fill, design, height, FACE_HEIGHT);
    fill(frame, 0, height, 2, FACE_HEIGHT);
    fill(frame, S - 2, height, 2, FACE_HEIGHT);
  }
  // Where it meets the wall at either end
  if (isSide) for (const y of [0, height - 2]) fill(frame, 0, y, S, 2);
  else for (const x of [0, S - 2]) fill(frame, x, 0, 2, height);
}

/**
 * Ragged fingers of rock reaching in from some sides, and a few loose bits past them.
 * Keeps clear of the outlines on open sides, and carries on down the front of the wall.
 */
function drawBlend(fill: Fill, colors: Colors, seed: number, reaching: number, open: number): void {
  const rng = createRng(seed);
  const covered = new Set<number>();
  const topHeight = open & SOUTH ? S - FACE_HEIGHT : S;
  for (const side of [N, E, SOUTH, W]) {
    let depth = 0;
    let run = 0;
    for (let i = 0; i < S; i++) {
      if (run-- <= 0) {
        depth = int(rng, 8);
        run = int(rng, 3);
      }
      const loose = rng() < 0.18 ? depth + 1 + int(rng, 3) : -1;
      if (!(reaching & side)) continue; // but still use up the same random numbers
      for (let d = 0; d <= loose || d < depth; d++) {
        if (d >= depth && d !== loose) continue;
        const inward = side === SOUTH || side === E ? S - 1 - d : d;
        covered.add(side === N || side === SOUTH ? inward * S + i : i * S + inward);
      }
    }
  }

  const margin = 3; // as deep as the outline and its lit edge get
  for (const pixel of covered) {
    const x = pixel % S;
    const y = Math.floor(pixel / S);
    if ((open & N && y < margin) || (open & W && x < margin) || (open & E && x >= S - margin)) continue;
    if (open & SOUTH && y >= S - 2) continue;
    const grain = hash(x, y, seed) % 100;
    let color = grain < 14 ? colors.dark : grain < 21 ? colors.light : colors.top;
    if (y === topHeight - 1 && open & SOUTH) color = colors.light;
    else if (y >= topHeight) color = grain < 30 ? colors.faceDark : colors.face;
    fill(color, x, y);
  }
}

/** `wall` differs from `colors` only for windows: see wallColors(). */
function drawStyle(fill: Fill, style: Style, colors: Colors, wall: Colors, rng: Rng, height: number): void {
  switch (style) {
    case 'plain':
      speckle(fill, rng, colors.dark, 9);
      speckle(fill, rng, colors.light, 4);
      break;
    case 'loam': // darker, clumpy soil
      for (let i = 0; i < 5; i++) fill('#7c4f35', int(rng, S) - 2, int(rng, S) - 1, 4 + int(rng, 4), 2 + int(rng, 2));
      speckle(fill, rng, colors.dark, 12);
      break;
    case 'pebbles':
      speckle(fill, rng, colors.dark, 6);
      for (let i = 1 + int(rng, 4); i > 0; i--) {
        const x = 1 + int(rng, 12);
        const y = 1 + int(rng, 12);
        const width = 2 + int(rng, 2);
        fill(colors.dark, x, y + 1, width + 1, 2);
        fill('#93877f', x, y, width, 2);
        fill('#b5aaa0', x, y);
      }
      break;
    case 'roots':
      speckle(fill, rng, colors.dark, 8);
      if (rng() < 0.6) drawRoot(fill, rng);
      break;
    case 'strata': // layered rock
      for (let y = 2 + int(rng, 2); y < S; y += 4) {
        const x = int(rng, 6);
        fill(colors.dark, x, y, 6 + int(rng, 8), 1);
        fill(colors.light, x + 1, y + 1, 3 + int(rng, 5), 1);
      }
      speckle(fill, rng, colors.dark, 3);
      break;
    case 'moss':
      speckle(fill, rng, colors.dark, 7);
      for (let i = 0; i < 4; i++) {
        const x = int(rng, 13);
        const y = int(rng, 13);
        fill('#56704f', x, y, 3 + int(rng, 3), 2);
        fill('#7a9765', x + 1, y, 2, 1);
      }
      break;
    case 'crystal':
      speckle(fill, rng, colors.dark, 8);
      for (let i = 0; i < 2; i++) {
        const x = 2 + int(rng, 11);
        const y = 2 + int(rng, 9);
        fill('#8f7ad0', x, y, 1, 4);
        fill('#c3b2f5', x, y + 1, 1, 1);
        fill(colors.dark, x + 1, y + 1, 1, 3);
      }
      break;
    case 'brick':
    case 'worn':
      for (let y = 0; y < S; y += 4) {
        const joint = y % 8 === 0 ? 4 : 12;
        // Tint a brick here and there. Each starts and ends at a joint.
        if (rng() < 0.45) fill(rng() < 0.5 ? '#ad5247' : '#94403a', joint + 1, y, S - joint - 1, 3);
        fill(colors.dark, 0, y + 3, S, 1);
        fill(colors.dark, joint, y, 1, 3);
      }
      if (style === 'worn') {
        for (let i = 0; i < 3; i++) fill(colors.dark, int(rng, 14), int(rng, 14), 2, 2);
        speckle(fill, rng, colors.light, 5);
      }
      break;
    case 'planks':
    case 'weathered':
      for (let y = 0; y < S; y += 4) {
        if (rng() < 0.5) fill(rng() < 0.5 ? '#b3976f' : '#987d59', 0, y, S, 3);
        fill(colors.dark, 0, y + 3, S, 1);
        fill('#8f7552', int(rng, 11), y + 1, 3 + int(rng, 3), 1); // grain
        if (rng() < 0.4) {
          const joint = 3 + int(rng, 10);
          fill(colors.dark, joint, y, 1, 3);
          fill('#5a4733', joint - 2, y + 1); // a nail either side
          fill('#5a4733', joint + 2, y + 1);
        }
      }
      if (style === 'weathered') {
        for (let i = 0; i < 3; i++) fill('#8d8574', int(rng, 12), int(rng, 4) * 4, 3 + int(rng, 4), 2);
        const x = 3 + int(rng, 9);
        const y = int(rng, 4) * 4;
        fill(colors.dark, x, y, 3, 3); // a knot
        fill('#5a4733', x + 1, y + 1);
      }
      break;
    case 'plates': // big riveted sheets, with a seam down the middle of some
      fill(colors.dark, 0, S - 1, S, 1);
      fill(colors.dark, S - 1, 0, 1, S);
      fill('#41505f', 0, 0, S - 1, 1);
      fill('#41505f', 0, 0, 1, S - 1);
      for (const [x, y] of [[2, 2], [S - 4, 2], [2, S - 4], [S - 4, S - 4]]) {
        fill('#6b8093', x, y);
        fill(colors.dark, x + 1, y + 1);
      }
      if (rng() < 0.4) fill(colors.dark, 7, 0, 1, S);
      for (let i = 0; i < 2; i++) fill('#3d4a58', 3 + int(rng, 7), 4 + int(rng, 7), 2 + int(rng, 4), 1); // scuffs
      break;
    case 'vents':
      fill(colors.dark, 0, S - 1, S, 1);
      fill(colors.dark, S - 1, 0, 1, S);
      for (let y = 3; y < 12; y += 2) {
        fill('#171d25', 3, y, 9, 1);
        fill('#4d5e6e', 3, y + 1, 9, 1);
      }
      break;
    case 'window': // a thin frame where the glass meets the wall at either end
      drawGlass(fill, rng, 1, 0, S - 2, height);
      fill(wall.dark, 0, 0, 1, height);
      fill(wall.dark, S - 1, 0, 1, height);
      break;
    case 'sideWindow':
      drawGlass(fill, rng, 0, 1, S, height - 2);
      fill(wall.dark, 0, 0, S, 1);
      fill(wall.dark, 0, height - 1, S, 1);
      break;
  }
}

/** Glass from deep to pale. It's palest towards the light, at the top left. */
const GLASS = ['#2c6288', '#3a7ba3', '#4d97bd', '#69b2d2', '#8accdf'];
const GLASS_EDGE = '#1d4463'; // where the frame shades it
const GLASS_RIM = '#b9e8f2'; // the lit edge opposite
const GLASS_GLINT = '#f4feff';

/** A recessed pane that fades from pale to deep, with a soft band of reflected sky across it. */
function drawGlass(fill: Fill, rng: Rng, x: number, y: number, width: number, height: number): void {
  const sheen = 7 + int(rng, 5); // where the reflection crosses the top
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const across = (px + py) / (width + height - 2);
      const dither = (px + py) % 2 === 0 ? 0.2 : -0.2;
      let shade = Math.round((1 - across) * 3 + dither);
      const offset = px + py - sheen;
      if (offset >= 0 && offset < 5) shade++; // the broad band
      if (offset === 7) shade++; // and a fine one beside it
      fill(GLASS[Math.max(0, Math.min(GLASS.length - 1, shade))], x + px, y + py);
    }
  }
  fill(GLASS_EDGE, x, y, width, 1);
  fill(GLASS_EDGE, x, y, 1, height);
  fill(GLASS_RIM, x + 2, y + height - 1, width - 2, 1);
  fill(GLASS_RIM, x + width - 1, y + 2, 1, height - 2);
  // A sparkle where the band is brightest
  fill(GLASS_GLINT, x + 3, y + 2, 2, 1);
  fill(GLASS_GLINT, x + 2, y + 3, 1, 2);
}

function drawFace(fill: Fill, tile: PlainTile, style: Style, colors: Colors, rng: Rng, y: number): void {
  if (isWindow(tile)) {
    fill(wallColors(tile).face, 0, y, S, FACE_HEIGHT);
    if (style === 'sideWindow') return; // the glass faces sideways
    // Two panes over a slim sill
    fill(GLASS_EDGE, 1, y, S - 2, FACE_HEIGHT);
    for (const x of [1, 8]) {
      fill(GLASS[2], x, y, x === 1 ? 6 : 7, 4);
      fill(GLASS[1], x + 3, y + 2, x === 1 ? 3 : 4, 2);
      fill(GLASS[4], x, y, 3, 1);
      fill(GLASS[4], x, y + 1, 2, 1);
      fill(GLASS_GLINT, x + 1, y);
    }
    fill(wallColors(tile).light, 1, y + 4, S - 2, 1);
    return;
  }
  fill(colors.face, 0, y, S, FACE_HEIGHT);
  if (tile === Tile.Brick) {
    fill(colors.faceDark, 0, y + 3, S, 1);
    fill(colors.faceDark, 4, y, 1, 3);
    fill(colors.faceDark, 12, y + 3, 1, 3);
  } else if (tile === Tile.WoodWall) {
    fill(colors.faceDark, 0, y + 2, S, 1);
    fill(colors.faceDark, 0, y + 5, S, 1);
    fill(colors.faceDark, 2 + int(rng, 12), y + 3, 1, 2);
  } else if (tile === Tile.Steel) {
    fill('#3fb8c8', 0, y + 1, S, 1); // a strip of light all the way round
    fill('#246874', 0, y + 2, S, 1);
    fill(colors.faceDark, 0, y + 4, S, 1);
    fill(colors.faceDark, S - 1, y + 3, 1, 3);
  } else {
    fill(colors.faceDark, 0, S - 2, S, 2);
    for (let i = 0; i < 4; i++) fill(colors.faceDark, int(rng, S), y + 1, 1 + int(rng, 2), 2 + int(rng, 3));
  }
}

/** Outlines open sides, lit from the top left. Natural walls get a ragged silhouette. */
function drawEdges(fill: Fill, tile: WallTile, { light: lit, dark: unlit }: Colors, rng: Rng, open: number, topHeight: number): void {
  const natural = tile === Tile.Dirt || tile === Tile.Stone || tile === Tile.Bedrock;

  /** How far the edge is worn back at each pixel along it: 0 or 1, in short runs. */
  const wear = (): number[] => {
    let depth = 0;
    return Array.from({ length: S }, () => {
      if (natural && rng() < 0.3) depth = 1 - depth;
      return depth;
    });
  };

  if (open & SOUTH) fill(lit, 0, topHeight - 1, S, 1);
  wear().forEach((d, x) => {
    if (!(open & N)) return;
    fill(FLOOR, x, 0, 1, d);
    fill(OUTLINE, x, d);
    fill(lit, x, d + 1);
  });
  wear().forEach((d, y) => {
    if (!(open & W)) return;
    fill(FLOOR, 0, y, d, 1);
    fill(OUTLINE, d, y);
    if (y < topHeight) fill(lit, d + 1, y);
  });
  wear().forEach((d, y) => {
    if (!(open & E)) return;
    fill(FLOOR, S - d, y, d, 1);
    fill(OUTLINE, S - 1 - d, y);
    if (y < topHeight) fill(unlit, S - 2 - d, y);
  });
  wear().forEach((d, x) => {
    if (!(open & SOUTH)) return;
    fill(FLOOR_SHADOW, x, S - d, 1, d);
    fill(OUTLINE, x, S - 1 - d);
  });

  if (natural) roundCorners(fill, open, FLOOR, FLOOR_SHADOW);
}

/** Cuts off the corners where two open sides meet, showing the ground behind. */
function roundCorners(fill: Fill, open: number, aboveColor: string, belowColor: string): void {
  for (const [sides, x, y, dx, dy] of [
    [N | W, 0, 0, 1, 1],
    [N | E, S - 1, 0, -1, 1],
    [SOUTH | W, 0, S - 1, 1, -1],
    [SOUTH | E, S - 1, S - 1, -1, -1],
  ]) {
    if ((open & sides) !== sides) continue;
    const background = dy < 0 ? belowColor : aboveColor;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3 - i; j++) fill(background, x + dx * i, y + dy * j);
      fill(OUTLINE, x + dx * i, y + dy * (3 - i));
    }
    fill(OUTLINE, x + dx * 3, y);
  }
}

/** A long, mostly horizontal strand with a short offshoot. */
function drawRoot(fill: Fill, rng: Rng): void {
  let y = 3 + int(rng, 9);
  const start = int(rng, 4);
  const end = 11 + int(rng, 5);
  const fork = start + 3 + int(rng, 5);
  for (let x = start; x < end; x++) {
    if (rng() < 0.3) y += rng() < 0.5 ? -1 : 1;
    fill('#5f3c2a', x, y + 1);
    fill('#a67c54', x, y);
    if (x === fork) {
      fill('#a67c54', x + 1, y + 1);
      fill('#a67c54', x + 2, y + 2, 1, 2);
    }
  }
}

/** A thin line that wanders right, left or down one pixel at a time. */
function drawCrack(fill: Fill, rng: Rng, color: string, length: number): void {
  let x = 2 + int(rng, 12);
  let y = 1 + int(rng, 9);
  const direction = rng() < 0.5 ? -1 : 1;
  for (let i = 0; i < length; i++) {
    fill(color, x, y);
    if (rng() < 0.5) x += direction;
    else y += 1;
  }
}
