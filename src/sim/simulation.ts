import { generateMap } from './generate';
import { PROP_TYPES, type Prop, type PropKind } from './props';
import { Tile, TILE_SIZE, type World } from './world';

// The game rules. Nothing in src/sim may import Phaser or touch the DOM: that
// is what lets a co-op host (or a server, or a test) run the same code.

export const TICK_RATE = 60;
const DT = 1 / TICK_RATE;

const PLAYER_SPEED = 110; // px/s
const PLAYER_HALF = 5; // half the collision box, px
const MUZZLE_DISTANCE = 8;
const DOOR_REACH = 24; // from the player's centre to the door's, px
const FIRE_COOLDOWN_TICKS = 7;
const BULLET_SPEED = 380;
const BULLET_LIFE_TICKS = 70;
const BULLET_DAMAGE = 1;
const BULLET_SUBSTEPS = 3;

/** Everything a player can do in one tick. Plain data, so it can be sent over a network. */
export interface PlayerInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aim: number; // radians
  fire: boolean;
  interact: boolean; // true only on the tick the key was pressed, not while held
}

export interface Player {
  id: number;
  x: number;
  y: number;
  aim: number;
  cooldown: number;
}

export interface Bullet {
  id: number;
  ownerId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  lastPropId: number; // so that passing through a bush damages it only once
}

/** Things that happened during a tick, for rendering, sound and (later) networking. */
export type SimEvent =
  | { type: 'shot'; playerId: number; x: number; y: number; angle: number }
  | { type: 'bulletHit'; x: number; y: number; tile: Tile }
  | { type: 'tileDamaged'; tx: number; ty: number; tile: Tile }
  | { type: 'tileDestroyed'; tx: number; ty: number; tile: Tile }
  | { type: 'propDamaged' | 'propDestroyed'; id: number; kind: PropKind; x: number; y: number }
  | { type: 'doorToggled'; tx: number; ty: number };

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const toTile = (px: number) => Math.floor(px / TILE_SIZE);

export class Simulation {
  readonly world: World;
  readonly players: Player[] = [];
  bullets: Bullet[] = [];
  tick = 0;

  private readonly spawn: { x: number; y: number };
  private nextId = 1;

  constructor(readonly seed: number) {
    const { world, spawn } = generateMap(seed);
    this.world = world;
    this.spawn = { x: (spawn.tx + 0.5) * TILE_SIZE, y: (spawn.ty + 0.5) * TILE_SIZE };
  }

  addPlayer(): Player {
    const player: Player = { id: this.nextId++, ...this.spawn, aim: 0, cooldown: 0 };
    this.players.push(player);
    return player;
  }

  /** Advances one fixed tick. Players without an input stand still. */
  step(inputs: ReadonlyMap<number, PlayerInput>): SimEvent[] {
    const events: SimEvent[] = [];
    this.tick++;
    for (const player of this.players) this.stepPlayer(player, inputs.get(player.id), events);
    this.bullets = this.bullets.filter((bullet) => this.stepBullet(bullet, events));
    return events;
  }

  private stepPlayer(player: Player, input: PlayerInput | undefined, events: SimEvent[]): void {
    if (player.cooldown > 0) player.cooldown--;
    if (!input) return;

    // Normalise so that diagonals aren't faster.
    const scale = (PLAYER_SPEED * DT) / Math.max(1, Math.hypot(input.moveX, input.moveY));
    this.movePlayer(player, input.moveX * scale, input.moveY * scale);
    if (input.interact) this.toggleDoor(player, events);
    player.aim = input.aim;

    if (input.fire && player.cooldown === 0) {
      player.cooldown = FIRE_COOLDOWN_TICKS;
      const dx = Math.cos(input.aim);
      const dy = Math.sin(input.aim);
      const x = player.x + dx * MUZZLE_DISTANCE;
      const y = player.y + dy * MUZZLE_DISTANCE;
      this.bullets.push({
        id: this.nextId++,
        ownerId: player.id,
        x,
        y,
        vx: dx * BULLET_SPEED,
        vy: dy * BULLET_SPEED,
        life: BULLET_LIFE_TICKS,
        lastPropId: 0,
      });
      events.push({ type: 'shot', playerId: player.id, x, y, angle: input.aim });
    }
  }

  /** Moves one axis at a time, so that players slide along walls. */
  private movePlayer(player: Player, dx: number, dy: number): void {
    player.x += dx;
    for (const box of this.obstaclesAt(player.x, player.y)) {
      if (dx > 0) player.x = Math.min(player.x, box.left - PLAYER_HALF);
      if (dx < 0) player.x = Math.max(player.x, box.right + PLAYER_HALF);
    }
    player.y += dy;
    for (const box of this.obstaclesAt(player.x, player.y)) {
      if (dy > 0) player.y = Math.min(player.y, box.top - PLAYER_HALF);
      if (dy < 0) player.y = Math.max(player.y, box.bottom + PLAYER_HALF);
    }
  }

  /** The door this player would open or close by interacting, if one is in reach. */
  doorInReach(player: Player): { tx: number; ty: number } | null {
    let nearest = null;
    let nearestDistance = DOOR_REACH;
    const reachTiles = Math.ceil(DOOR_REACH / TILE_SIZE);
    const px = toTile(player.x);
    const py = toTile(player.y);
    for (let ty = py - reachTiles; ty <= py + reachTiles; ty++) {
      for (let tx = px - reachTiles; tx <= px + reachTiles; tx++) {
        const tile = this.world.get(tx, ty);
        if (tile !== Tile.Door && tile !== Tile.DoorOpen) continue;
        const distance = Math.hypot((tx + 0.5) * TILE_SIZE - player.x, (ty + 0.5) * TILE_SIZE - player.y);
        if (distance > nearestDistance || this.isDoorBlocked(tx, ty)) continue;
        nearestDistance = distance;
        nearest = { tx, ty };
      }
    }
    return nearest;
  }

  /** A door can't close on anyone standing in the doorway. */
  private isDoorBlocked(tx: number, ty: number): boolean {
    return this.players.some((p) => this.tilesUnder(p.x, p.y).some(([x, y]) => x === tx && y === ty));
  }

  private toggleDoor(player: Player, events: SimEvent[]): void {
    const door = this.doorInReach(player);
    if (!door) return;
    this.world.toggleDoor(door.tx, door.ty);
    events.push({ type: 'doorToggled', ...door });
  }

  /** Every solid tile and prop that a player at this position would overlap. */
  private obstaclesAt(x: number, y: number): Box[] {
    const boxes: Box[] = [];
    for (const [tx, ty] of this.tilesUnder(x, y)) {
      if (this.world.isSolid(tx, ty)) {
        const left = tx * TILE_SIZE;
        const top = ty * TILE_SIZE;
        boxes.push({ left, top, right: left + TILE_SIZE, bottom: top + TILE_SIZE });
      }
      const prop = this.world.propAt(tx, ty);
      if (!prop || !PROP_TYPES[prop.kind].solid) continue;
      const box = propBox(prop);
      const overlaps =
        x + PLAYER_HALF > box.left &&
        x - PLAYER_HALF < box.right &&
        y + PLAYER_HALF > box.top &&
        y - PLAYER_HALF < box.bottom;
      if (overlaps) boxes.push(box);
    }
    return boxes;
  }

  /** The tiles that a player at this position overlaps. */
  private tilesUnder(x: number, y: number): [number, number][] {
    const tiles: [number, number][] = [];
    // The far edges are exclusive: touching a wall isn't overlapping it.
    const right = Math.ceil((x + PLAYER_HALF) / TILE_SIZE) - 1;
    const bottom = Math.ceil((y + PLAYER_HALF) / TILE_SIZE) - 1;
    for (let ty = toTile(y - PLAYER_HALF); ty <= bottom; ty++) {
      for (let tx = toTile(x - PLAYER_HALF); tx <= right; tx++) {
        tiles.push([tx, ty]);
      }
    }
    return tiles;
  }

  /** Returns whether the bullet is still flying. */
  private stepBullet(bullet: Bullet, events: SimEvent[]): boolean {
    // In small steps, so that bullets can't jump over a thin prop.
    for (let i = 0; i < BULLET_SUBSTEPS; i++) {
      bullet.x += (bullet.vx * DT) / BULLET_SUBSTEPS;
      bullet.y += (bullet.vy * DT) / BULLET_SUBSTEPS;
      if (this.bulletHitsTile(bullet, events) || this.bulletHitsProp(bullet, events)) return false;
    }
    return --bullet.life > 0;
  }

  private bulletHitsTile(bullet: Bullet, events: SimEvent[]): boolean {
    const tx = toTile(bullet.x);
    const ty = toTile(bullet.y);
    if (!this.world.isSolid(tx, ty)) return false;
    const tile = this.world.get(tx, ty);
    events.push({ type: 'bulletHit', x: bullet.x, y: bullet.y, tile });
    const result = this.world.damage(tx, ty, BULLET_DAMAGE);
    if (result === 'damaged') events.push({ type: 'tileDamaged', tx, ty, tile });
    if (result === 'destroyed') events.push({ type: 'tileDestroyed', tx, ty, tile });
    return true;
  }

  /** Returns whether the prop stopped the bullet. */
  private bulletHitsProp(bullet: Bullet, events: SimEvent[]): boolean {
    const prop = this.world.propAt(toTile(bullet.x), toTile(bullet.y));
    if (!prop || prop.id === bullet.lastPropId) return false;
    const box = propBox(prop);
    if (bullet.x < box.left || bullet.x > box.right || bullet.y < box.top || bullet.y > box.bottom) return false;

    bullet.lastPropId = prop.id;
    const destroyed = this.world.damageProp(prop, BULLET_DAMAGE) === 'destroyed';
    events.push({
      type: destroyed ? 'propDestroyed' : 'propDamaged',
      id: prop.id,
      kind: prop.kind,
      x: bullet.x,
      y: bullet.y,
    });
    return PROP_TYPES[prop.kind].solid;
  }
}

function propBox(prop: Prop): Box {
  const { halfWidth, halfHeight } = PROP_TYPES[prop.kind];
  const x = (prop.tx + 0.5) * TILE_SIZE;
  const y = (prop.ty + 0.5) * TILE_SIZE;
  return { left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight };
}
