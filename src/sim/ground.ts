import { groundTile, isBesideDoor, wouldBlockPath } from './props';
import { Tile, type World } from './world';

// Checks shared by whatever is placed outdoors once everything else is there.

const TREE_COVERS = 2; // how far up the screen a tree reaches, in tiles

/** Whether something solid could stand here: off the paths, in plain sight, and not in anything's way. */
export function isClearGround(world: World, tx: number, ty: number): boolean {
  const tile = world.get(tx, ty);
  if (tile !== Tile.Floor && tile !== Tile.Grass) return false;
  if (world.buildingAt(tx, ty) || world.propAt(tx, ty)) return false;
  if (isBesideDoor(world, tx, ty) || wouldBlockPath(world, tx, ty)) return false;
  return !isUnderSconce(world, tx, ty) && !isBehindTree(world, tx, ty);
}

function isUnderSconce(world: World, tx: number, ty: number): boolean {
  return [[1, 0], [-1, 0], [0, -1]].some(([dx, dy]) => {
    const prop = world.propAt(tx + dx, ty + dy);
    if (prop?.kind !== 'sconce') return false;
    const ground = groundTile(prop);
    return ground.tx === tx && ground.ty === ty;
  });
}

function isBehindTree(world: World, tx: number, ty: number): boolean {
  for (let y = ty + 1; y <= ty + TREE_COVERS; y++) {
    for (let x = tx - 1; x <= tx + 1; x++) {
      const kind = world.propAt(x, y)?.kind;
      if (kind === 'tree' || kind === 'deadTree') return true;
    }
  }
  return false;
}
