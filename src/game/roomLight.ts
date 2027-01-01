import type Phaser from 'phaser';
import { isOutdoors, isWindow, Tile, TILE_SIZE, type World } from '../sim/world';

// Light from a floor lamp, open fridge or sconce. Walls and closed doors stop it, but it gets out through
// windows, open doors and holes, and spills across the ground outside. It sinks a little way into rock.

const LAMP_X = 128; // how far the lamp itself lights, px
const LAMP_Y = 100;
const SPILL_LENGTH = 38; // of the patch of light outside a window, px
const SPILL_WIDTH = 7; // half of it, at the window; it widens further out
const SPILL_STRENGTH = 0.85;
const REACH_X = LAMP_X + 24; // of the whole picture
const REACH_Y = LAMP_Y + 32;
const ROCK_DEPTH = 26; // how far light sinks into rock before it's gone, px
const BLOCK = 2; // worked out in squares of this many pixels
const COLUMNS = (REACH_X * 2) / BLOCK;
const ROWS = (REACH_Y * 2) / BLOCK;
const RAY_STEP = 3; // px
const BANDS = 12;

const Material = { Open: 0, Rock: 1, House: 2 } as const;

const DIRECTIONS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

const isRock = (tile: Tile) => tile === Tile.Dirt || tile === Tile.Stone || tile === Tile.Bedrock;

const blocksLight = (world: World, tx: number, ty: number) => world.isSolid(tx, ty) && !isWindow(world.get(tx, ty));

/** Whether a change to one tile could alter the light from a lamp at another. */
export const isInLampReach = (lamp: { tx: number; ty: number }, tx: number, ty: number) =>
  Math.abs(lamp.tx - tx) * TILE_SIZE <= REACH_X && Math.abs(lamp.ty - ty) * TILE_SIZE <= REACH_Y;

export interface RoomLight {
  /** How far it lights, relative to a floor lamp. At most 1. */
  reach: number;
  /** Whether it's strong enough to spill across the ground outside. */
  spills: boolean;
}

/** Draws the light in white, centred on the lamp's tile, making or reusing the texture called `key`. */
export function paintRoomLight(scene: Phaser.Scene, key: string, world: World, lampX: number, lampY: number, { reach, spills: canSpill }: RoomLight): void {
  const [width, height] = [REACH_X * 2, REACH_Y * 2];
  const [centreX, centreY] = [(lampX + 0.5) * TILE_SIZE, (lampY + 0.5) * TILE_SIZE];
  const toTile = (px: number) => Math.floor(px / TILE_SIZE);

  /** Whether nothing stands between the lamp and a point, given in pixels. */
  const canSee = (x: number, y: number): boolean => {
    const steps = Math.ceil(Math.hypot(x - centreX, y - centreY) / RAY_STEP);
    for (let i = 1; i <= steps; i++) {
      const along = i / steps;
      if (blocksLight(world, toTile(centreX + (x - centreX) * along), toTile(centreY + (y - centreY) * along))) return false;
    }
    return true;
  };
  const canSeeTile = (tx: number, ty: number) => canSee((tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE);

  // The walls and windows of houses are lit a whole tile at a time, if the light reaches any open tile beside them.
  const litWalls = new Map<number, boolean>();
  const isWallLit = (tx: number, ty: number): boolean => {
    const id = ty * world.width + tx;
    let lit = litWalls.get(id);
    if (lit === undefined) {
      lit = false;
      for (let y = ty - 1; y <= ty + 1; y++) {
        for (let x = tx - 1; x <= tx + 1; x++) if (!blocksLight(world, x, y) && canSeeTile(x, y)) lit = true;
      }
      litWalls.set(id, lit);
    }
    return lit;
  };

  const spills = canSpill ? findSpills(world, lampX, lampY, canSeeTile) : [];
  /** How brightly light through a window or doorway falls on a point, from 0 to 1. */
  const spillAt = (x: number, y: number): number => {
    let brightest = 0;
    for (const { fromX, fromY, dx, dy } of spills) {
      const out = (x - fromX) * dx + (y - fromY) * dy;
      const aside = Math.abs((x - fromX) * dy + (y - fromY) * dx);
      if (out < 0 || out > SPILL_LENGTH || aside > SPILL_WIDTH + out * 0.3) continue;
      brightest = Math.max(brightest, SPILL_STRENGTH * (1 - out / SPILL_LENGTH));
    }
    return brightest;
  };

  const texture = scene.textures.exists(key)
    ? (scene.textures.get(key) as Phaser.Textures.CanvasTexture)
    : scene.textures.createCanvas(key, width, height)!;
  const ctx = texture.getContext();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#ffffff';
  const brightness = new Float32Array(COLUMNS * ROWS);
  const material = new Uint8Array(COLUMNS * ROWS); // all open to begin with
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const dx = (column + 0.5) * BLOCK - REACH_X;
      const dy = (row + 0.5) * BLOCK - REACH_Y;
      const [x, y] = [centreX + dx, centreY + dy];
      const [tx, ty] = [toTile(x), toTile(y)];
      const i = row * COLUMNS + column;
      if (isRock(world.get(tx, ty))) {
        material[i] = Material.Rock;
        continue;
      }
      const isWall = world.isSolid(tx, ty);
      const distance = Math.hypot(dx / LAMP_X, dy / LAMP_Y) / reach;
      if (distance < 1 && (isWall ? isWallLit(tx, ty) : canSee(x, y))) brightness[i] = (1 - distance) ** 0.8;
      if (isWall) material[i] = Material.House;
      else brightness[i] = Math.max(brightness[i], spillAt(x, y));
    }
  }
  sinkIntoRock(brightness, material);

  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const dither = (column + row) % 2 === 0 ? 0.25 : -0.25;
      const level = Math.min(BANDS, Math.floor(brightness[row * COLUMNS + column] * BANDS + 0.5 + dither));
      if (level <= 0) continue;
      ctx.globalAlpha = level / BANDS;
      ctx.fillRect(column * BLOCK, row * BLOCK, BLOCK, BLOCK);
    }
  }
  ctx.globalAlpha = 1;
  texture.refresh();
}

/**
 * Lights up rock by how far it is from the nearest lit ground. Lighting whole tiles,
 * as for houses, would make the edge of the light a staircase.
 */
function sinkIntoRock(brightness: Float32Array, material: Uint8Array): void {
  // Spreads outwards from the lit ground, with each square remembering where its light came from.
  const source = new Int32Array(brightness.length).fill(-1);
  const distance = new Float64Array(brightness.length).fill(Infinity);
  const queue: number[] = [];
  for (let i = 0; i < brightness.length; i++) {
    if (material[i] !== Material.Open || brightness[i] <= 0) continue;
    source[i] = i;
    distance[i] = 0;
    queue.push(i);
  }
  for (const i of queue) {
    const from = source[i];
    const [fromColumn, fromRow] = [from % COLUMNS, Math.floor(from / COLUMNS)];
    const [column, row] = [i % COLUMNS, Math.floor(i / COLUMNS)];
    for (let y = Math.max(0, row - 1); y <= Math.min(ROWS - 1, row + 1); y++) {
      for (let x = Math.max(0, column - 1); x <= Math.min(COLUMNS - 1, column + 1); x++) {
        const n = y * COLUMNS + x;
        if (material[n] !== Material.Rock) continue;
        const depth = Math.hypot(x - fromColumn, y - fromRow) * BLOCK;
        if (depth >= ROCK_DEPTH || depth >= distance[n]) continue;
        distance[n] = depth;
        source[n] = from;
        queue.push(n);
      }
    }
  }
  for (let i = 0; i < brightness.length; i++) {
    if (material[i] !== Material.Rock || source[i] < 0) continue;
    const left = 1 - distance[i] / ROCK_DEPTH;
    brightness[i] = brightness[source[i]] * left * left * (3 - 2 * left);
  }
}

/** Where light leaves the lamp's building, and which way it's heading. */
function findSpills(world: World, lampX: number, lampY: number, canSeeTile: (tx: number, ty: number) => boolean) {
  const spills: { fromX: number; fromY: number; dx: number; dy: number }[] = [];
  const building = world.buildingAt(lampX, lampY);
  if (!building) return spills;
  for (let ty = building.y; ty < building.y + building.height; ty++) {
    for (let tx = building.x; tx < building.x + building.width; tx++) {
      for (const [dx, dy] of DIRECTIONS) {
        // Openings have the outdoors on one side and the room on the other.
        if (!isOutdoors(world.get(tx + dx, ty + dy)) || blocksLight(world, tx, ty)) continue;
        if (blocksLight(world, tx - dx, ty - dy) || !canSeeTile(tx - dx, ty - dy)) continue;
        spills.push({ fromX: (tx + 0.5 + dx / 2) * TILE_SIZE, fromY: (ty + 0.5 + dy / 2) * TILE_SIZE, dx, dy });
      }
    }
  }
  return spills;
}
