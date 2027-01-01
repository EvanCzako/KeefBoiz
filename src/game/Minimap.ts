import type { PropKind } from '../sim/props';
import type { Player } from '../sim/simulation';
import { Tile, TILE_SIZE, type World } from '../sim/world';

// The whole map in the corner of the screen, on a canvas in index.html. Hiding it
// lasts until it's shown again, whatever levels come and go.

const SCALE = 2; // canvas pixels per tile

const TILE_COLORS: Record<Tile, string> = {
  [Tile.Floor]: '#5f5058',
  [Tile.Dirt]: '#3a2a24',
  [Tile.Stone]: '#343644',
  [Tile.Bedrock]: '#1f1a2e',
  [Tile.WoodFloor]: '#8a6242',
  [Tile.Brick]: '#c25a4c',
  [Tile.Window]: '#8ccbe8',
  [Tile.Door]: '#f0c050',
  [Tile.DoorOpen]: '#f0c050',
  [Tile.Water]: '#3a86b0',
  [Tile.Pier]: '#a87848',
  [Tile.WoodWall]: '#d0a468',
  [Tile.WoodWindow]: '#8ccbe8',
  [Tile.Grass]: '#4f8048',
  [Tile.Path]: '#8f7a58',
  [Tile.InnerDoor]: '#b0c0a8',
  [Tile.InnerDoorOpen]: '#b0c0a8',
  [Tile.Sidewalk]: '#a0a2b0',
  [Tile.Steel]: '#6fe0e8',
  [Tile.SteelWindow]: '#c8f6ff',
  [Tile.SteelDoor]: '#f0c050',
  [Tile.SteelDoorOpen]: '#f0c050',
};
/** The few props that are worth showing. */
const PROP_COLORS: Partial<Record<PropKind, string>> = {
  tree: '#2f5a34',
  well: '#c8d4e8',
  campfire: '#ff9a48',
  fenceAcross: '#d8dce8',
  fenceDown: '#d8dce8',
  fenceCorner: '#d8dce8',
  serverRack: '#2c6f86',
  mainframe: '#2c6f86',
};
const OUTLINE = '#0f0b14';
const PLAYER_COLORS = ['#ff5a50', '#6ee070']; // as their hats
const VILLAGER_COLOR = '#ffe9a8';

export class Minimap {
  private canvas = document.getElementById('minimap') as HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  /** The map itself, one pixel per tile. */
  private ground: CanvasRenderingContext2D;

  constructor(private world: World) {
    this.canvas.width = world.width * SCALE;
    this.canvas.height = world.height * SCALE;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    const ground = document.createElement('canvas');
    ground.width = world.width;
    ground.height = world.height;
    this.ground = ground.getContext('2d')!;
    for (let ty = 0; ty < world.height; ty++) for (let tx = 0; tx < world.width; tx++) this.refresh(tx, ty);
  }

  toggle(): void {
    this.canvas.hidden = !this.canvas.hidden;
  }

  /** For when a tile, or the prop on it, has changed. */
  refresh(tx: number, ty: number): void {
    const prop = this.world.propAt(tx, ty);
    this.ground.fillStyle = (prop && PROP_COLORS[prop.kind]) ?? TILE_COLORS[this.world.get(tx, ty)];
    this.ground.fillRect(tx, ty, 1, 1);
  }

  /** `view` is the part of the world on screen, in pixels. */
  draw(
    players: readonly Player[],
    me: Player,
    villagers: readonly { x: number; y: number }[],
    view: { x: number; y: number; width: number; height: number },
  ): void {
    if (this.canvas.hidden) return;
    const { ctx } = this;
    const at = (px: number) => Math.round((px / TILE_SIZE) * SCALE);
    ctx.drawImage(this.ground.canvas, 0, 0, this.canvas.width, this.canvas.height);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(at(view.x) + 0.5, at(view.y) + 0.5, at(view.width) - 1, at(view.height) - 1);

    const dot = (x: number, y: number, size: number, color: string, outline: string) => {
      const [left, top] = [at(x) - (size >> 1), at(y) - (size >> 1)];
      ctx.fillStyle = outline;
      ctx.fillRect(left - 1, top - 1, size + 2, size + 2);
      ctx.fillStyle = color;
      ctx.fillRect(left, top, size, size);
    };
    for (const { x, y } of villagers) dot(x, y, 2, VILLAGER_COLOR, OUTLINE);
    // The local player last, so that they're never covered.
    const colorOf = (player: Player) => PLAYER_COLORS[players.indexOf(player) % PLAYER_COLORS.length];
    for (const player of players) if (player !== me) dot(player.x, player.y, 4, colorOf(player), OUTLINE);
    dot(me.x, me.y, 4, colorOf(me), '#ffffff');
  }
}
