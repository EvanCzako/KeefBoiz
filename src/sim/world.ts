import { PROP_TYPES, type Prop, type PropKind } from './props';

export const TILE_SIZE = 16;

export const Tile = {
  Floor: 0,
  Dirt: 1,
  Stone: 2,
  Bedrock: 3,
  WoodFloor: 4,
  Brick: 5,
  Window: 6,
  Door: 7, // closed
  DoorOpen: 8,
  Water: 9,
  Pier: 10,
} as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

/** Hit points by tile. 0 means it can't be damaged. */
export const MAX_HP: Record<Tile, number> = {
  [Tile.Floor]: 0,
  [Tile.Dirt]: 3,
  [Tile.Stone]: 6,
  [Tile.Bedrock]: 0,
  [Tile.WoodFloor]: 0,
  [Tile.Brick]: 5,
  [Tile.Window]: 1,
  [Tile.Door]: 3,
  [Tile.DoorOpen]: 0,
  [Tile.Water]: 0,
  [Tile.Pier]: 0,
};

const NOT_SOLID: ReadonlySet<Tile> = new Set([
  Tile.Floor,
  Tile.WoodFloor,
  Tile.DoorOpen,
  Tile.Water,
  Tile.Pier,
]);
const BUILDING_PARTS: ReadonlySet<Tile> = new Set([Tile.Brick, Tile.Window, Tile.Door]);

export type DamageResult = 'none' | 'damaged' | 'destroyed';

export class World {
  private readonly tiles: Uint8Array;
  private readonly hp: Uint8Array;
  private readonly propsByTile = new Map<number, Prop>();
  private nextPropId = 1;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.tiles = new Uint8Array(width * height);
    this.hp = new Uint8Array(width * height);
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  /** Everything outside the map counts as bedrock. */
  get(tx: number, ty: number): Tile {
    return this.inBounds(tx, ty) ? (this.tiles[ty * this.width + tx] as Tile) : Tile.Bedrock;
  }

  set(tx: number, ty: number, tile: Tile, hp = MAX_HP[tile]): void {
    if (!this.inBounds(tx, ty)) return;
    const i = ty * this.width + tx;
    this.tiles[i] = tile;
    this.hp[i] = hp;
  }

  getHp(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.hp[ty * this.width + tx] : 0;
  }

  /** Whether this is a wall, which stops both players and bullets. */
  isSolid(tx: number, ty: number): boolean {
    return !NOT_SOLID.has(this.get(tx, ty));
  }

  /** Whether this is neither wall nor water. Players can wade, but villagers stay on dry land. */
  isDryLand(tx: number, ty: number): boolean {
    return !this.isSolid(tx, ty) && this.get(tx, ty) !== Tile.Water;
  }

  get props(): Iterable<Prop> {
    return this.propsByTile.values();
  }

  propAt(tx: number, ty: number): Prop | undefined {
    return this.inBounds(tx, ty) ? this.propsByTile.get(ty * this.width + tx) : undefined;
  }

  propById(id: number): Prop | undefined {
    return [...this.propsByTile.values()].find((prop) => prop.id === id);
  }

  addProp(kind: PropKind, tx: number, ty: number, flickers = false): Prop {
    const prop = { id: this.nextPropId++, kind, tx, ty, hp: PROP_TYPES[kind].hp, flickers, on: true };
    this.propsByTile.set(ty * this.width + tx, prop);
    return prop;
  }

  damageProp(prop: Prop, amount: number): DamageResult {
    prop.hp -= amount;
    if (prop.hp > 0) return 'damaged';
    this.propsByTile.delete(prop.ty * this.width + prop.tx);
    return 'destroyed';
  }

  /** Opens or closes a door. Its remaining hit points carry over. */
  toggleDoor(tx: number, ty: number): void {
    const tile = this.get(tx, ty);
    if (tile !== Tile.Door && tile !== Tile.DoorOpen) return;
    this.tiles[ty * this.width + tx] = tile === Tile.Door ? Tile.DoorOpen : Tile.Door;
  }

  damage(tx: number, ty: number, amount: number): DamageResult {
    const tile = this.get(tx, ty);
    if (MAX_HP[tile] === 0) return 'none';
    const remaining = this.getHp(tx, ty) - amount;
    if (remaining <= 0) {
      this.set(tx, ty, BUILDING_PARTS.has(tile) ? Tile.WoodFloor : Tile.Floor);
      return 'destroyed';
    }
    this.hp[ty * this.width + tx] = remaining;
    return 'damaged';
  }
}
