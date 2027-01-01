import type { Rect } from './structures';
import { PROP_TYPES, startsOff, type Prop, type PropKind } from './props';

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
  WoodWall: 11,
  WoodWindow: 12, // a window in a wooden wall
  Grass: 13,
  Path: 14,
  InnerDoor: 15, // between rooms of a building, closed
  InnerDoorOpen: 16,
  Sidewalk: 17,
  Steel: 18, // these four are only in server farms
  SteelWindow: 19,
  SteelDoor: 20, // closed
  SteelDoorOpen: 21,
} as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

/** Hit points by tile. 0 means it can't be damaged. */
export const MAX_HP: Record<Tile, number> = {
  [Tile.Floor]: 0,
  [Tile.Dirt]: 3,
  [Tile.Stone]: 6,
  [Tile.Bedrock]: 0,
  [Tile.WoodFloor]: 0,
  [Tile.Brick]: 10, // survives a direct rocket hit; a second one breaks it
  [Tile.Window]: 1,
  [Tile.Door]: 3,
  [Tile.DoorOpen]: 0,
  [Tile.Water]: 0,
  [Tile.Pier]: 0,
  [Tile.WoodWall]: 4,
  [Tile.WoodWindow]: 1,
  [Tile.Grass]: 0,
  [Tile.Path]: 0,
  [Tile.InnerDoor]: 2,
  [Tile.InnerDoorOpen]: 0,
  [Tile.Sidewalk]: 0,
  [Tile.Steel]: 40, // the toughest there is: seven direct rocket hits
  [Tile.SteelWindow]: 8,
  [Tile.SteelDoor]: 12,
  [Tile.SteelDoorOpen]: 0,
};

const NOT_SOLID: ReadonlySet<Tile> = new Set([
  Tile.Floor,
  Tile.WoodFloor,
  Tile.DoorOpen,
  Tile.Water,
  Tile.Pier,
  Tile.Grass,
  Tile.Path,
  Tile.Sidewalk,
  Tile.InnerDoorOpen,
  Tile.SteelDoorOpen,
]);
const BUILDING_PARTS: ReadonlySet<Tile> = new Set([
  Tile.Brick,
  Tile.WoodWall,
  Tile.Window,
  Tile.WoodWindow,
  Tile.Door,
  Tile.InnerDoor,
  Tile.Steel,
  Tile.SteelWindow,
  Tile.SteelDoor,
]);

/** Whether this is open ground outside a building. */
export const isOutdoors = (tile: Tile) =>
  tile === Tile.Floor || tile === Tile.Grass || tile === Tile.Path || tile === Tile.Sidewalk;

export const isWindow = (tile: Tile) => tile === Tile.Window || tile === Tile.WoodWindow || tile === Tile.SteelWindow;

export const isClosedDoor = (tile: Tile) => tile === Tile.Door || tile === Tile.InnerDoor || tile === Tile.SteelDoor;
export const isOpenDoor = (tile: Tile) => tile === Tile.DoorOpen || tile === Tile.InnerDoorOpen || tile === Tile.SteelDoorOpen;

const OPPOSITE_DOOR = new Map<Tile, Tile>([
  [Tile.Door, Tile.DoorOpen],
  [Tile.DoorOpen, Tile.Door],
  [Tile.InnerDoor, Tile.InnerDoorOpen],
  [Tile.InnerDoorOpen, Tile.InnerDoor],
  [Tile.SteelDoor, Tile.SteelDoorOpen],
  [Tile.SteelDoorOpen, Tile.SteelDoor],
]);

export const contains = ({ x, y, width, height }: Rect, tx: number, ty: number) =>
  tx >= x && ty >= y && tx < x + width && ty < y + height;

export type DamageResult = 'none' | 'damaged' | 'destroyed';

export class World {
  /** Every house, walls included. They stay listed however damaged they get. */
  readonly buildings: Rect[] = [];
  /** The buildings of server farms, which nobody lives in. */
  readonly serverFarms: Rect[] = [];
  /** Closets and side rooms within buildings. Each includes any outer walls beside it, but not the walls dividing it off. */
  readonly rooms: Rect[] = [];
  /** What rugs cover, in tiles. Purely for show. */
  readonly rugs: Rect[] = [];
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

  /** The house or server farm that this is within, if any. */
  buildingAt(tx: number, ty: number): Rect | undefined {
    return this.buildings.find((building) => contains(building, tx, ty)) ?? this.serverFarmAt(tx, ty);
  }

  serverFarmAt(tx: number, ty: number): Rect | undefined {
    return this.serverFarms.find((farm) => contains(farm, tx, ty));
  }

  /** The closet or side room that this is within, if any. */
  roomAt(tx: number, ty: number): Rect | undefined {
    return this.rooms.find((room) => contains(room, tx, ty));
  }

  /** Whether this is part of a building, inside or out. */
  isBuilding(tx: number, ty: number): boolean {
    const tile = this.get(tx, ty);
    return BUILDING_PARTS.has(tile) || tile === Tile.WoodFloor || isOpenDoor(tile);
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

  addProp(kind: PropKind, tx: number, ty: number, extra: Partial<Pick<Prop, 'flickers' | 'facing'>> = {}): Prop {
    const { flickers = false, facing = 'down' } = extra;
    const on = !startsOff(kind);
    const prop: Prop = { id: this.nextPropId++, kind, tx, ty, hp: PROP_TYPES[kind].hp, flickers, on, facing };
    this.propsByTile.set(ty * this.width + tx, prop);
    return prop;
  }

  removeProp(prop: Prop): void {
    this.propsByTile.delete(prop.ty * this.width + prop.tx);
  }

  damageProp(prop: Prop, amount: number): DamageResult {
    prop.hp -= amount;
    if (prop.hp > 0) return 'damaged';
    this.removeProp(prop);
    return 'destroyed';
  }

  /** Opens or closes a door. Its remaining hit points carry over. */
  toggleDoor(tx: number, ty: number): void {
    const toggled = OPPOSITE_DOOR.get(this.get(tx, ty));
    if (toggled !== undefined) this.tiles[ty * this.width + tx] = toggled;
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
