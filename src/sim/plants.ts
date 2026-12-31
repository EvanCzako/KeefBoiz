import type { Layout } from './layout';
import { isBesideDoor, PROP_TYPES, wouldBlockPath, type PropKind } from './props';
import { randomInt, type Rng } from './rng';
import { wobblyOval, type Point } from './structures';
import { isOutdoors, Tile, type World } from './world';

// Grassy regions, and the trees and bushes that mostly grow in them. Done last,
// so that changing it leaves the buildings and props of existing seeds alone.

const CLEARING_GRASS_CHANCE = 0.6;
const STRAY_MEADOWS = [5, 8] as const;
const MEADOW_RADIUS = [6, 12] as const;

// Plants per grass tile
const TREES_ON_GRASS = 0.06;
const BUSHES_ON_GRASS = 0.05;
// Out on the bare cave floor, on top of the bushes that props.ts scatters
const STRAY_TREES = [2, 4] as const;
const DEAD_TREES = [5, 9] as const;

const TREE_SPACING = 2.2; // tiles
/** How far up the screen a tree reaches, in tiles. It shouldn't hide things people need to see. */
const TREE_COVERS = 2;

export function growPlants(world: World, rng: Rng, spawn: Point, layout: Layout): void {
  const bare = tilesOf(world, Tile.Floor);
  const pick = (tiles: Point[]) => tiles[randomInt(rng, 0, tiles.length - 1)];

  const sowGrass = ({ tx, ty }: Point) => {
    const [radiusX, radiusY] = [randomInt(rng, ...MEADOW_RADIUS), randomInt(rng, ...MEADOW_RADIUS)];
    const inside = wobblyOval(rng, tx + 0.5, ty + 0.5, radiusX, radiusY);
    for (let y = ty - radiusY; y <= ty + radiusY; y++) {
      for (let x = tx - radiusX; x <= tx + radiusX; x++) {
        if (world.get(x, y) === Tile.Floor && inside(x, y)) world.set(x, y, Tile.Grass);
      }
    }
  };
  for (const clearing of layout.clearings) if (rng() < CLEARING_GRASS_CHANCE) sowGrass(clearing);
  for (let i = randomInt(rng, ...STRAY_MEADOWS); i > 0; i--) sowGrass(pick(bare));

  const trees: Point[] = [];
  const plant = (kind: PropKind, { tx, ty }: Point): boolean => {
    if (!isOutdoors(world.get(tx, ty)) || world.propAt(tx, ty) || isBesideDoor(world, tx, ty)) return false;
    if (Math.abs(tx - spawn.tx) <= 1 && Math.abs(ty - spawn.ty) <= 1) return false;
    if (PROP_TYPES[kind].solid) {
      if (trees.some((t) => Math.hypot(t.tx - tx, t.ty - ty) < TREE_SPACING)) return false;
      if (wouldHideSomething(world, tx, ty) || wouldBlockPath(world, tx, ty)) return false;
      trees.push({ tx, ty });
    }
    world.addProp(kind, tx, ty);
    return true;
  };
  const scatter = (kind: PropKind, count: number, tiles: Point[]) => {
    if (tiles.length === 0) return;
    for (let placed = 0, tries = 0; placed < count && tries < count * 10; tries++) {
      if (plant(kind, pick(tiles))) placed++;
    }
  };

  const grass = tilesOf(world, Tile.Grass);
  const stillBare = tilesOf(world, Tile.Floor);
  scatter('tree', Math.round(grass.length * TREES_ON_GRASS), grass);
  scatter('bush', Math.round(grass.length * BUSHES_ON_GRASS), grass);
  scatter('tree', randomInt(rng, ...STRAY_TREES), stillBare);
  scatter('deadTree', randomInt(rng, ...DEAD_TREES), stillBare);
}

function tilesOf(world: World, tile: Tile): Point[] {
  const tiles: Point[] = [];
  for (let ty = 0; ty < world.height; ty++) {
    for (let tx = 0; tx < world.width; tx++) if (world.get(tx, ty) === tile) tiles.push({ tx, ty });
  }
  return tiles;
}

/** Whether a tree here would stand in front of a building, or a prop other than a plant. */
function wouldHideSomething(world: World, tx: number, ty: number): boolean {
  for (let y = ty - TREE_COVERS; y < ty; y++) {
    for (let x = tx - 1; x <= tx + 1; x++) {
      const prop = world.propAt(x, y);
      if (prop && prop.kind !== 'bush' && prop.kind !== 'tree' && prop.kind !== 'deadTree') return true;
      if (world.isBuilding(x, y)) return true;
    }
  }
  return false;
}
