import { expect, it } from 'vitest';
import { tileFrame, TILESET_FRAMES } from '../src/game/tileset';
import { generateMap } from '../src/sim/generate';
import { Tile, World } from '../src/sim/world';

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
  for (const tile of [Tile.Floor, Tile.Dirt, Tile.Stone, Tile.Bedrock, Tile.Brick, Tile.WoodWall, Tile.Grass]) {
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
