import { expect, it } from 'vitest';
import { blendFrame, BLENDING_ROCKS, tileFrame, TILESET_FRAMES } from '../src/game/tileset';
import { generateMap } from '../src/sim/generate';
import type { Rect } from '../src/sim/structures';
import { contains, Tile, World } from '../src/sim/world';

it('only uses frames that exist, and varies the look of each material', () => {
  const { world } = generateMap(42);
  const frames = new Map<Tile, Set<number>>();
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const frame = tileFrame(world, x, y, 42);
      expect(Number.isInteger(frame) && frame >= 0 && frame < TILESET_FRAMES).toBe(true);
      const tile = world.get(x, y);
      frames.set(tile, (frames.get(tile) ?? new Set()).add(frame));
    }
  }
  for (const tile of [Tile.Floor, Tile.Dirt, Tile.Stone, Tile.Bedrock, Tile.Brick, Tile.WoodWall, Tile.Grass, Tile.Path, Tile.Sidewalk]) {
    expect(frames.get(tile)!.size).toBeGreaterThan(5);
  }
});

it('changes a wall when a neighbour is destroyed', () => {
  const world = new World(5, 5);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) world.set(x, y, Tile.Dirt);
  const before = tileFrame(world, 2, 2, 1);
  world.damage(3, 2, 99);
  expect(tileFrame(world, 2, 2, 1)).not.toBe(before);
});

it('keeps side doors and windows sideways after the walls around them are destroyed', () => {
  for (const tile of [Tile.Door, Tile.Window, Tile.WoodWindow]) {
    // Cave floor to the west, building interior to the east.
    const side = new World(3, 3);
    // Cave floor to the south, building interior to the north.
    const front = new World(3, 3);
    for (let i = 0; i < 3; i++) {
      side.set(1, i, Tile.WoodFloor);
      side.set(2, i, Tile.WoodFloor);
      front.set(i, 0, Tile.WoodFloor);
      front.set(i, 1, Tile.WoodFloor);
    }
    side.set(1, 1, tile);
    front.set(1, 1, tile);
    // All four sides are open in both, so only the direction can differ.
    expect(tileFrame(side, 1, 1, 1)).not.toBe(tileFrame(front, 1, 1, 1));
    // It's the same with grass outside.
    const onGrass = new World(3, 3);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) onGrass.set(x, y, x === 0 ? Tile.Grass : side.get(x, y));
    expect(tileFrame(onGrass, 1, 1, 1)).toBe(tileFrame(side, 1, 1, 1));
  }
});

it('blends harder rock into softer rock, but not back again, until it is destroyed', () => {
  const world = new World(4, 3);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) world.set(x, y, x < 2 ? Tile.Dirt : Tile.Stone);
  expect(blendFrame(world, 1, 1, 1, Tile.Stone)).toBeGreaterThanOrEqual(0);
  expect(blendFrame(world, 1, 1, 1, Tile.Bedrock)).toBe(-1);
  expect(blendFrame(world, 0, 1, 1, Tile.Stone)).toBe(-1);
  for (const rock of BLENDING_ROCKS) expect(blendFrame(world, 2, 1, 1, rock)).toBe(-1);
  world.damage(2, 1, 99);
  expect(blendFrame(world, 1, 1, 1, Tile.Stone)).toBe(-1);
});

it('only uses blending frames that exist', () => {
  const { world } = generateMap(42);
  for (const rock of BLENDING_ROCKS) {
    const frames = new Set<number>();
    for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) frames.add(blendFrame(world, x, y, 42, rock));
    expect(frames.size).toBeGreaterThan(10);
    expect(Math.max(...frames)).toBeLessThan(TILESET_FRAMES);
  }
});

it('gives each building one kind of floor, apart from its closets, with several kinds across the map', () => {
  const { world } = generateMap(42);
  // The four drawings of each kind of floor come in two shades, so compare them in groups of eight.
  const roomKinds = new Map<Rect, Set<number>>();
  const kinds = world.buildings.map(({ x, y, width, height }) => {
    const found = new Set<number>();
    for (let ty = y; ty < y + height; ty++) {
      for (let tx = x; tx < x + width; tx++) {
        if (world.get(tx, ty) !== Tile.WoodFloor) continue;
        const kind = Math.floor(tileFrame(world, tx, ty, 42) / 8);
        const room = world.roomAt(tx, ty);
        if (room) roomKinds.set(room, (roomKinds.get(room) ?? new Set()).add(kind));
        else found.add(kind);
      }
    }
    expect(found.size).toBe(1);
    for (const [room, inRoom] of roomKinds) {
      if (!contains({ x, y, width, height }, room.x, room.y)) continue;
      expect(inRoom.size).toBe(1);
      expect(found).not.toContain([...inRoom][0]);
    }
    return [...found][0];
  });
  expect(new Set(kinds).size).toBeGreaterThan(3);

  // Breaking a wall shows the same floor as the rest of the building.
  const i = world.buildings.findIndex(({ x, y }) => !world.roomAt(x, y) && world.isSolid(x, y));
  const { x, y } = world.buildings[i];
  world.damage(x, y, 99);
  expect(Math.floor(tileFrame(world, x, y, 42) / 8)).toBe(kinds[i]);
});

it('gives each kind of door several designs, shared by all the inner doors of a building', () => {
  const designs = { [Tile.DoorOpen]: new Set<number>(), [Tile.InnerDoorOpen]: new Set<number>() };
  for (let site = 0; site < 30; site++) {
    const world = new World(40, 12);
    world.buildings.push({ x: site, y: 1, width: 10, height: 10 });
    for (let y = 1; y < 11; y++) for (let x = site; x < site + 10; x++) world.set(x, y, Tile.WoodFloor);
    for (const tile of [Tile.DoorOpen, Tile.InnerDoorOpen] as const) {
      world.set(site + 3, 5, tile);
      world.set(site + 6, 7, tile);
      const frame = tileFrame(world, site + 3, 5, 1);
      expect(tileFrame(world, site + 6, 7, 1)).toBe(frame);
      designs[tile].add(frame % 32); // there are 32 pictures of open doors for each kind of floor
    }
  }
  expect(designs[Tile.DoorOpen].size).toBe(3);
  expect(designs[Tile.InnerDoorOpen].size).toBe(3);
});
