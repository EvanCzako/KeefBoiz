import Phaser from 'phaser';
import { isEquipment } from '../sim/props';
import type { Point, Rect } from '../sim/structures';
import { Tile, TILE_SIZE, type World } from '../sim/world';
import type { Glow } from './Darkness';
import { isInLampReach, paintRoomLight } from './roomLight';
import { hash } from './tileset';

// The glow from inside server farms. It comes from the equipment as a whole, not
// one light for each rack, and fades as that's destroyed. Like the light in
// houses, walls stop it, but it gets out through windows and open doors.

const SPACING = 6; // tiles between lights in one room
const FED_BY = 5; // how near equipment has to be to power one, tiles
const ROOM_LIGHT = { reach: 0.8, spills: true };
const PULSE_MS = 6000; // slow enough to be barely noticeable
const PULSE = 0.08;
/** `glow` pushes back the darkness, and `tint` is added on top. Each farm has one of these throughout. */
const COLORS = [
  { glow: 0x3a92a8, tint: 0x40d0e8 }, // cyan
  { glow: 0x3f9a74, tint: 0x48e0a0 }, // green
  { glow: 0x6a62b4, tint: 0x8c78ff }, // violet
  { glow: 0x3f74b8, tint: 0x4c98ff }, // blue
];
const TINT_ALPHA = 0.15;

interface FarmLight extends Point {
  key: string;
  image: Phaser.GameObjects.Image;
  color: (typeof COLORS)[number];
  /** Where the equipment that feeds it stood to begin with. */
  sources: Point[];
  strength: number;
}

export class FarmLights {
  private readonly lights: FarmLight[] = [];
  private readonly stale = new Set<FarmLight>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: World,
    seed: number,
    depth: number,
  ) {
    for (const farm of world.serverFarms) {
      const color = COLORS[hash(farm.x, farm.y, seed) % COLORS.length];
      for (const { tx, ty } of spread(world, farm)) {
        const key = `farmLight-${this.lights.length}`;
        paintRoomLight(scene, key, world, tx, ty, ROOM_LIGHT);
        const image = scene.add
          .image((tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE, key)
          .setDepth(depth)
          .setTint(color.tint)
          .setBlendMode(Phaser.BlendModes.ADD);
        const sources = tilesIn(farm).filter((tile) => {
          const prop = world.propAt(tile.tx, tile.ty);
          return prop && isEquipment(prop.kind) && Math.hypot(tile.tx - tx, tile.ty - ty) <= FED_BY;
        });
        this.lights.push({ tx, ty, key, image, color, sources, strength: 1 });
      }
    }
  }

  /** For when a wall or door changes. */
  relight(tx: number, ty: number): void {
    for (const light of this.lights) if (isInLampReach(light, tx, ty)) this.stale.add(light);
  }

  update(time: number): void {
    for (const { key, tx, ty } of this.stale) paintRoomLight(this.scene, key, this.world, tx, ty, ROOM_LIGHT);
    this.stale.clear();
    for (const light of this.lights) {
      const standing = light.sources.filter(({ tx, ty }) => this.world.propAt(tx, ty)).length;
      const power = light.sources.length > 0 ? standing / light.sources.length : 0;
      const pulse = 1 - PULSE / 2 + (PULSE / 2) * Math.sin((time / PULSE_MS) * Math.PI * 2 + light.tx);
      light.strength = power * pulse;
      light.image.setAlpha(light.strength * TINT_ALPHA);
    }
  }

  *glows(): Iterable<Glow> {
    for (const { image, key, color, strength } of this.lights) {
      if (strength > 0) yield { x: image.x, y: image.y, texture: key, color: color.glow, scale: 1, alpha: strength };
    }
  }
}

function tilesIn({ x, y, width, height }: Rect): Point[] {
  return Array.from({ length: width * height }, (_, i) => ({ tx: x + (i % width), ty: y + Math.floor(i / width) }));
}

/** Evenly spaced spots on the floor, so that every room has at least one. */
function spread(world: World, farm: Rect): Point[] {
  const spots: Point[] = [];
  const floor = tilesIn(farm).filter(({ tx, ty }) => world.get(tx, ty) === Tile.WoodFloor);
  for (const room of new Set(floor.map(({ tx, ty }) => world.roomAt(tx, ty)))) {
    const inRoom = floor.filter(({ tx, ty }) => world.roomAt(tx, ty) === room);
    const middle = {
      tx: inRoom.reduce((sum, { tx }) => sum + tx, 0) / inRoom.length,
      ty: inRoom.reduce((sum, { ty }) => sum + ty, 0) / inRoom.length,
    };
    const placed: Point[] = [];
    // The corners first, a little way in, or else just the middle.
    const byReach = [...inRoom].sort((a, b) => Math.hypot(b.tx - middle.tx, b.ty - middle.ty) - Math.hypot(a.tx - middle.tx, a.ty - middle.ty));
    const roomy = byReach.filter(({ tx, ty }) => [-2, 2].every((d) => world.get(tx + d, ty) === Tile.WoodFloor && world.get(tx, ty + d) === Tile.WoodFloor));
    for (const spot of roomy) if (placed.every((other) => Math.hypot(other.tx - spot.tx, other.ty - spot.ty) >= SPACING)) placed.push(spot);
    if (placed.length === 0) placed.push(byReach[byReach.length - 1]);
    spots.push(...placed);
  }
  return spots;
}
