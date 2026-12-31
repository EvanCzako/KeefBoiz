import { generateMap } from './generate';
import {
  bumpedIntoSomething,
  frighten,
  NPC_HITBOX,
  NPC_PANIC_SPEED,
  NPC_WALK_SPEED,
  spawnVillagers,
  think,
  type Npc,
} from './npcs';
import { createRng, type Rng } from './rng';
import { facingStep, isSwitchable, PROP_TYPES, type Prop, type PropKind } from './props';
import { healthy, stepSickness, type Sickness } from './sickness';
import { BARREL_BURN_TICKS, BARREL_FUSE_TICKS, BLAST, GAS, LOOSE_BARREL, PIERCE_CHANCE, WEAPON_ORDER, WEAPONS, type WeaponKind } from './weapons';
import { isClosedDoor, isOpenDoor, isWindow, Tile, TILE_SIZE, type World } from './world';

// The game rules. Nothing in src/sim may import Phaser or touch the DOM: that
// is what lets a co-op host (or a server, or a test) run the same code.

export const TICK_RATE = 60;
const DT = 1 / TICK_RATE;

const PLAYER_SPEED = 110; // px/s
const BODY_HALF = 5; // half the collision box of players and npcs, px
const MUZZLE_DISTANCE = 8;
const REACH = 24; // from the player's centre to the middle of the thing they're using, px
const STEP_ASIDE = 11; // from the middle of a chair to just clear of it, px
const SEATED_THROW_DISTANCE = 7.5; // far enough to clear their own chair, but not reach a wall, px
const WADING_SPEED = 0.45; // as a fraction of walking speed
const RETCHING_SPEED = 0.3; // how fast players can still shuffle along, as a fraction
const QUEASY_NPC_SPEED = 0.6;
const GRENADE_FRICTION = 0.965; // speed kept each tick
const GRENADE_BOUNCE = 0.5; // speed kept on hitting a wall
const SCARE_RANGE = 3; // how far explosions frighten npcs, in blast radii
const BULLET_SUBSTEPS = 3;

/** Everything a player can do in one tick. Plain data, so it can be sent over a network. */
export interface PlayerInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aim: number; // radians
  fire: boolean;
  // These two are true only on the tick the key was pressed, not while held.
  interact: boolean;
  switchWeapon: boolean;
}

export interface Player {
  id: number;
  x: number;
  y: number;
  aim: number;
  weapon: WeaponKind;
  cooldown: number;
  sickness: Sickness;
  seat: Seat | null;
}

/** Where a player is sitting. Their position is the middle of the chair. */
export interface Seat {
  propId: number;
  tx: number;
  ty: number;
  /** Where they were before sitting down. */
  fromX: number;
  fromY: number;
  /** Whether they've let go of the movement keys since. Until then, moving doesn't get them up. */
  settled: boolean;
}

/** Anything fired from a weapon, rockets included. */
export interface Bullet {
  id: number;
  ownerId: number;
  weapon: WeaponKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  lastPropId: number; // so that passing through a bush damages it only once
}

/** A fish, thrown and waiting to go off. */
export interface Grenade {
  id: number;
  x: number;
  y: number;
  vx: number; // px per tick
  vy: number;
  ticksLeft: number;
}

/** A barrel with a hole in its side, careering about until it explodes. */
export interface LooseBarrel {
  id: number;
  x: number;
  y: number;
  vx: number; // px per tick
  vy: number;
  /** The way it's being pushed, in radians. The hole is on the opposite side. */
  heading: number;
  spin: number; // radians per second
  hp: number;
  ticksLeft: number;
}

export interface GasCloud {
  id: number;
  x: number;
  y: number;
  ticksLeft: number;
}

/** Clouds billow out quickly, then hold their size until they've gone. */
export function gasRadius({ ticksLeft }: GasCloud): number {
  const grown = Math.min(1, (GAS.lifeTicks - ticksLeft) / GAS.growTicks);
  return GAS.radius * (0.35 + 0.65 * (1 - (1 - grown) ** 2));
}

/** Things that happened during a tick, for rendering, sound and (later) networking. */
export type SimEvent =
  | { type: 'shot'; weapon: WeaponKind; playerId: number; x: number; y: number; angle: number }
  | { type: 'npcHurt' | 'npcDied'; id: number; x: number; y: number }
  | { type: 'gasReleased'; x: number; y: number; from: 'fish' | 'outhouse' }
  /** `facing` is in radians. */
  | { type: 'vomited'; x: number; y: number; facing: number }
  | { type: 'explosion'; x: number; y: number }
  | { type: 'propToggled'; id: number }
  /** The prop has gone, and there's a LooseBarrel instead. */
  | { type: 'barrelPierced'; id: number }
  | { type: 'bulletHit'; x: number; y: number; tile: Tile }
  | { type: 'tileDamaged'; tx: number; ty: number; tile: Tile }
  | { type: 'tileDestroyed'; tx: number; ty: number; tile: Tile }
  | { type: 'propDamaged' | 'propDestroyed'; id: number; kind: PropKind; x: number; y: number }
  | { type: 'doorToggled'; tx: number; ty: number };

/** Something a player can use with the interact key. */
export type Interactable = { type: 'door'; tx: number; ty: number } | { type: 'switch' | 'seat'; prop: Prop };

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
  npcs: Npc[] = [];
  bullets: Bullet[] = [];
  grenades: Grenade[] = [];
  gasClouds: GasCloud[] = [];
  looseBarrels: LooseBarrel[] = [];
  /** Ones still standing. */
  private burningBarrels: { prop: Prop; ticksLeft: number }[] = [];
  /** Barrels that have burst and are about to explode. */
  private fuses: { x: number; y: number; ticksLeft: number }[] = [];
  tick = 0;

  private readonly spawn: { x: number; y: number };
  private nextId = 1;
  /** For npc behaviour. Separate from map generation, which has its own. */
  private readonly rng: Rng;

  constructor(readonly seed: number) {
    const { world, spawn, layout } = generateMap(seed);
    this.world = world;
    this.spawn = { x: (spawn.tx + 0.5) * TILE_SIZE, y: (spawn.ty + 0.5) * TILE_SIZE };
    this.rng = createRng(seed ^ 0x5eed);
    this.npcs = spawnVillagers(world, this.rng, layout.clearings, spawn, () => this.nextId++);
  }

  /** Players start at the spawn, unless told to start somewhere else. */
  addPlayer({ x, y } = this.spawn): Player {
    const player: Player = {
      id: this.nextId++,
      x,
      y,
      aim: 0,
      weapon: WEAPON_ORDER[0],
      cooldown: 0,
      sickness: healthy(),
      seat: null,
    };
    this.players.push(player);
    return player;
  }

  removePlayer(id: number): void {
    const index = this.players.findIndex((player) => player.id === id);
    if (index >= 0) this.players.splice(index, 1);
  }

  /** Advances one fixed tick. Players without an input stand still. */
  step(inputs: ReadonlyMap<number, PlayerInput>): SimEvent[] {
    const events: SimEvent[] = [];
    this.tick++;
    for (const player of this.players) this.stepPlayer(player, inputs.get(player.id), events);
    this.stepGas(events);
    for (const npc of this.npcs) this.stepNpc(npc);
    this.grenades = this.grenades.filter((grenade) => this.stepGrenade(grenade, events));
    this.bullets = this.bullets.filter((bullet) => this.stepBullet(bullet, events));
    this.stepBarrels(events);
    return events;
  }

  private stepPlayer(player: Player, input: PlayerInput | undefined, events: SimEvent[]): void {
    if (player.cooldown > 0) player.cooldown--;
    if (player.seat && !this.chairOf(player.seat)) player.seat = null; // it broke under them
    if (!input) return;

    const moving = input.moveX !== 0 || input.moveY !== 0;
    const { seat } = player;
    if (seat) {
      if (!moving) seat.settled = true;
      if (input.interact || (moving && seat.settled)) this.standUp(player, input.moveX, input.moveY);
    } else if (input.interact) {
      this.interact(player, events);
    }

    // Normalise so that diagonals aren't faster.
    const retching = player.sickness.retchTicks > 0;
    const wading = this.isWading(player.x, player.y);
    const speed = PLAYER_SPEED * (retching ? RETCHING_SPEED : 1) * (wading ? WADING_SPEED : 1);
    const scale = (speed * DT) / Math.max(1, Math.hypot(input.moveX, input.moveY));
    if (!player.seat) this.moveBody(player, input.moveX * scale, input.moveY * scale, true);
    if (input.switchWeapon) {
      player.weapon = WEAPON_ORDER[(WEAPON_ORDER.indexOf(player.weapon) + 1) % WEAPON_ORDER.length];
    }
    player.aim = input.aim;

    if (input.fire && player.cooldown === 0 && !retching && !this.isInBed(player)) {
      const weapon = WEAPONS[player.weapon];
      player.cooldown = weapon.cooldownTicks;
      const dx = Math.cos(input.aim);
      const dy = Math.sin(input.aim);
      if (weapon.thrown) {
        // From the player's own position, which is never inside a wall, though it can be inside a chair.
        const reach = player.seat ? SEATED_THROW_DISTANCE : 0;
        const x = player.x + dx * reach;
        const y = player.y + dy * reach;
        const speed = weapon.speed * DT;
        this.grenades.push({ id: this.nextId++, x, y, vx: dx * speed, vy: dy * speed, ticksLeft: weapon.lifeTicks });
        events.push({ type: 'shot', weapon: player.weapon, playerId: player.id, x, y, angle: input.aim });
        return;
      }
      const x = player.x + dx * MUZZLE_DISTANCE;
      const y = player.y + dy * MUZZLE_DISTANCE;
      this.bullets.push({
        id: this.nextId++,
        ownerId: player.id,
        weapon: player.weapon,
        x,
        y,
        vx: dx * weapon.speed,
        vy: dy * weapon.speed,
        life: weapon.lifeTicks,
        lastPropId: 0,
      });
      events.push({ type: 'shot', weapon: player.weapon, playerId: player.id, x, y, angle: input.aim });
    }
  }

  /** Makes anyone in a cloud ill, and moves along the illness of anyone who has been. */
  private stepGas(events: SimEvent[]): void {
    this.gasClouds = this.gasClouds.filter((cloud) => --cloud.ticksLeft > 0);
    const cloudAt = ({ x, y }: { x: number; y: number }) =>
      this.gasClouds.find((cloud) => Math.hypot(cloud.x - x, cloud.y - y) <= gasRadius(cloud));

    for (const player of this.players) {
      const { vomited } = stepSickness(player.sickness, cloudAt(player) !== undefined, this.rng);
      if (vomited) events.push({ type: 'vomited', x: player.x, y: player.y, facing: player.aim });
    }
    for (const npc of this.npcs) {
      const cloud = cloudAt(npc);
      const { vomited, hurt } = stepSickness(npc.sickness, cloud !== undefined, this.rng);
      if (vomited) events.push({ type: 'vomited', x: npc.x, y: npc.y, facing: npc.facing });
      if (cloud && npc.panicTicks === 0) frighten(npc, cloud.x, cloud.y);
      if (hurt) {
        // Out of the cloud already? Then keep running the same way.
        const from = cloud ?? { x: npc.x - Math.cos(npc.fleeAngle), y: npc.y - Math.sin(npc.fleeAngle) };
        this.damageNpc(npc, 1, from.x, from.y, events);
      }
    }
  }

  /** Returns whether the grenade is still waiting to go off. */
  private stepGrenade(grenade: Grenade, events: SimEvent[]): boolean {
    const blocked = (x: number, y: number) => {
      const tx = toTile(x);
      const ty = toTile(y);
      // Fish go straight through glass.
      if (isWindow(this.world.get(tx, ty))) this.damageTile(tx, ty, 99, events);
      const prop = this.propTouching({ x, y });
      return this.world.isSolid(tx, ty) || (prop !== undefined && PROP_TYPES[prop.kind].solid);
    };
    // One axis at a time, to know which way to bounce.
    if (blocked(grenade.x + grenade.vx, grenade.y)) grenade.vx *= -GRENADE_BOUNCE;
    else grenade.x += grenade.vx;
    if (blocked(grenade.x, grenade.y + grenade.vy)) grenade.vy *= -GRENADE_BOUNCE;
    else grenade.y += grenade.vy;
    grenade.vx *= GRENADE_FRICTION;
    grenade.vy *= GRENADE_FRICTION;

    if (--grenade.ticksLeft > 0) return true;
    const { x, y } = grenade;
    this.releaseGas(x, y, 'fish', events);
    return false;
  }

  private releaseGas(x: number, y: number, from: 'fish' | 'outhouse', events: SimEvent[]): void {
    this.gasClouds.push({ id: this.nextId++, x, y, ticksLeft: GAS.lifeTicks });
    events.push({ type: 'gasReleased', x, y, from });
  }

  /** Explosions here can light more fuses, for later ticks. */
  private stepBarrels(events: SimEvent[]): void {
    this.burningBarrels = this.burningBarrels.filter((barrel) => {
      const { prop } = barrel;
      if (prop.hp <= 0) return false; // already gone
      if (--barrel.ticksLeft > 0) return true;
      this.damageProp(prop, prop.hp, (prop.tx + 0.5) * TILE_SIZE, (prop.ty + 0.5) * TILE_SIZE, events);
      return false;
    });

    this.looseBarrels = this.looseBarrels.filter((barrel) => {
      if (barrel.hp > 0 && --barrel.ticksLeft > 0) {
        this.moveLooseBarrel(barrel, events);
        return true;
      }
      this.explode(barrel.x, barrel.y, events);
      return false;
    });

    const due = this.fuses.filter((fuse) => fuse.ticksLeft-- <= 0);
    this.fuses = this.fuses.filter((fuse) => !due.includes(fuse));
    for (const { x, y } of due) this.explode(x, y, events);
  }

  /** `x` and `y` are where the shot went in. */
  private pierceBarrel(prop: Prop, x: number, y: number, events: SimEvent[]): void {
    const centre = { x: (prop.tx + 0.5) * TILE_SIZE, y: (prop.ty + 0.5) * TILE_SIZE };
    const heading = Math.atan2(centre.y - y, centre.x - x);
    this.world.removeProp(prop);
    events.push({ type: 'barrelPierced', id: prop.id });
    const { hp } = prop;
    this.looseBarrels.push({ id: this.nextId++, ...centre, vx: 0, vy: 0, heading, spin: 0, hp, ticksLeft: BARREL_BURN_TICKS });
  }

  /** Bounces off walls, solid props, players and villagers. */
  private moveLooseBarrel(barrel: LooseBarrel, events: SimEvent[]): void {
    const { thrust, friction, bounce, wobble, maxSpin, radius, hitDamage } = LOOSE_BARREL;
    barrel.spin = Math.max(-maxSpin, Math.min(maxSpin, barrel.spin + (this.rng() - 0.5) * wobble));
    barrel.heading += barrel.spin * DT;
    barrel.vx = (barrel.vx + Math.cos(barrel.heading) * thrust) * friction;
    barrel.vy = (barrel.vy + Math.sin(barrel.heading) * thrust) * friction;

    // One axis at a time, to know which way to bounce.
    let bounced = false;
    if (this.obstaclesAt(barrel.x + barrel.vx, barrel.y, true).length > 0) {
      barrel.vx *= -bounce;
      bounced = true;
    } else barrel.x += barrel.vx;
    if (this.obstaclesAt(barrel.x, barrel.y + barrel.vy, true).length > 0) {
      barrel.vy *= -bounce;
      bounced = true;
    } else barrel.y += barrel.vy;

    /** Bounces off someone, if it's touching them and not already on its way out. */
    const hits = (body: { x: number; y: number }): boolean => {
      const [dx, dy] = [barrel.x - body.x, barrel.y - body.y];
      const distance = Math.hypot(dx, dy) || 1;
      const approach = (barrel.vx * dx + barrel.vy * dy) / distance;
      if (distance > radius + BODY_HALF || approach >= 0) return false;
      barrel.vx -= ((1 + bounce) * approach * dx) / distance;
      barrel.vy -= ((1 + bounce) * approach * dy) / distance;
      bounced = true;
      return true;
    };
    for (const player of this.players) hits(player);
    for (const npc of this.npcs) if (hits(npc)) this.damageNpc(npc, hitDamage, barrel.x, barrel.y, events);

    if (!bounced) return;
    // Knocked off course, roughly the way it's now going.
    barrel.heading = Math.atan2(barrel.vy, barrel.vx) + (this.rng() - 0.5);
    barrel.spin = (this.rng() - 0.5) * 2 * maxSpin;
  }

  private stepNpc(npc: Npc): void {
    if (npc.sickness.retchTicks > 0) return; // too busy
    think(npc, this.rng);
    if (npc.moveX === 0 && npc.moveY === 0) return;
    const health = npc.sickness.nauseaTicks > 0 ? QUEASY_NPC_SPEED : 1;
    const distance = (npc.panicTicks > 0 ? NPC_PANIC_SPEED : NPC_WALK_SPEED) * health * DT;
    const { x, y } = npc;
    this.moveBody(npc, npc.moveX * distance, npc.moveY * distance, false);
    if (Math.hypot(npc.x - x, npc.y - y) < distance * 0.7) bumpedIntoSomething(npc, this.rng);
  }

  private damageNpc(npc: Npc, amount: number, fromX: number, fromY: number, events: SimEvent[]): void {
    npc.hp -= amount;
    if (npc.hp > 0) {
      frighten(npc, fromX, fromY);
    } else {
      this.npcs = this.npcs.filter((other) => other !== npc);
    }
    events.push({ type: npc.hp > 0 ? 'npcHurt' : 'npcDied', id: npc.id, x: npc.x, y: npc.y });
  }

  /** Whether someone at this position has their feet in a lake. */
  isWading(x: number, y: number): boolean {
    return this.world.get(toTile(x), toTile(y + BODY_HALF - 1)) === Tile.Water;
  }

  /** Moves one axis at a time, so that players and npcs slide along walls. */
  private moveBody(body: { x: number; y: number }, dx: number, dy: number, canWade: boolean): void {
    body.x += dx;
    for (const box of this.obstaclesAt(body.x, body.y, canWade)) {
      if (dx > 0) body.x = Math.min(body.x, box.left - BODY_HALF);
      if (dx < 0) body.x = Math.max(body.x, box.right + BODY_HALF);
    }
    body.y += dy;
    for (const box of this.obstaclesAt(body.x, body.y, canWade)) {
      if (dy > 0) body.y = Math.min(body.y, box.top - BODY_HALF);
      if (dy < 0) body.y = Math.max(body.y, box.bottom + BODY_HALF);
    }
  }

  /** The nearest thing this player could use, if any is in reach. Someone sitting has to get up first. */
  interactableInReach(player: Player): Interactable | null {
    if (player.seat) return null;
    let nearest: Interactable | null = null;
    let nearestDistance = REACH;
    const reachTiles = Math.ceil(REACH / TILE_SIZE);
    const px = toTile(player.x);
    const py = toTile(player.y);
    for (let ty = py - reachTiles; ty <= py + reachTiles; ty++) {
      for (let tx = px - reachTiles; tx <= px + reachTiles; tx++) {
        const distance = Math.hypot((tx + 0.5) * TILE_SIZE - player.x, (ty + 0.5) * TILE_SIZE - player.y);
        if (distance > nearestDistance) continue;
        const tile = this.world.get(tx, ty);
        const prop = this.world.propAt(tx, ty);
        const seat = this.seatAt(tx, ty);
        if ((isClosedDoor(tile) || isOpenDoor(tile)) && !this.isDoorBlocked(tx, ty)) {
          nearest = { type: 'door', tx, ty };
        } else if (prop && isSwitchable(prop.kind) && !isBehind(prop, player)) {
          nearest = { type: 'switch', prop };
        } else if (seat && !this.players.some((p) => p.seat?.propId === seat.id)) {
          nearest = { type: 'seat', prop: seat };
        } else {
          continue;
        }
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  /** A door can't close on anyone standing in the doorway. */
  private isDoorBlocked(tx: number, ty: number): boolean {
    return [...this.players, ...this.npcs].some((p) => this.tilesUnder(p.x, p.y).some(([x, y]) => x === tx && y === ty));
  }

  private interact(player: Player, events: SimEvent[]): void {
    const target = this.interactableInReach(player);
    if (target?.type === 'door') {
      const { tx, ty } = target;
      this.world.toggleDoor(tx, ty);
      events.push({ type: 'doorToggled', tx, ty });
    } else if (target?.type === 'switch') {
      target.prop.on = !target.prop.on;
      events.push({ type: 'propToggled', id: target.prop.id });
    } else if (target?.type === 'seat') {
      const { id, tx, ty } = target.prop;
      player.seat = { propId: id, tx, ty, fromX: player.x, fromY: player.y, settled: false };
      player.x = (tx + 0.5) * TILE_SIZE;
      player.y = (ty + 0.5) * TILE_SIZE;
    }
  }

  /** The chair or bed here, given either end of the bed. */
  private seatAt(tx: number, ty: number): Prop | undefined {
    const prop = this.world.propAt(tx, ty);
    if (prop?.kind === 'bedFoot') return this.world.propAt(tx, ty - 1);
    return prop?.kind === 'chair' || prop?.kind === 'bed' ? prop : undefined;
  }

  isInBed({ seat }: Player): boolean {
    return seat !== null && this.chairOf(seat)?.kind === 'bed';
  }

  /** The chair or bed someone is in, unless it's been destroyed. */
  chairOf({ propId, tx, ty }: Seat): Prop | undefined {
    const prop = this.world.propAt(tx, ty);
    return prop?.id === propId ? prop : undefined;
  }

  private standUp(player: Player, moveX: number, moveY: number): void {
    Object.assign(player, this.standingSpot(player, moveX, moveY));
    player.seat = null;
  }

  /**
   * Somewhere clear for a player to be on their feet: where they are, or if they're
   * sitting, beside the chair. Tries the way they're pushing, then where they came from.
   */
  standingSpot({ x, y, seat }: Player, moveX = 0, moveY = 0): { x: number; y: number } {
    if (!seat) return { x, y };
    const beside = (dx: number, dy: number) => ({ x: x + dx * STEP_ASIDE, y: y + dy * STEP_ASIDE });
    const from = { x: seat.fromX, y: seat.fromY };
    const spots = [from, beside(0, 1), beside(0, -1), beside(1, 0), beside(-1, 0)];
    if (moveX !== 0 || moveY !== 0) spots.unshift(beside(Math.sign(moveX), Math.sign(moveY)));
    // A door might have closed on where they came from, but then it's still the best guess.
    return spots.find((spot) => this.obstaclesAt(spot.x, spot.y, true).length === 0) ?? from;
  }

  /** Every impassable tile and prop that a player or npc at this position would overlap. */
  private obstaclesAt(x: number, y: number, canWade: boolean): Box[] {
    const boxes: Box[] = [];
    for (const [tx, ty] of this.tilesUnder(x, y)) {
      if (canWade ? this.world.isSolid(tx, ty) : !this.world.isDryLand(tx, ty)) {
        const left = tx * TILE_SIZE;
        const top = ty * TILE_SIZE;
        boxes.push({ left, top, right: left + TILE_SIZE, bottom: top + TILE_SIZE });
      }
      const prop = this.world.propAt(tx, ty);
      if (!prop || !PROP_TYPES[prop.kind].solid) continue;
      const box = propBox(prop);
      const overlaps =
        x + BODY_HALF > box.left &&
        x - BODY_HALF < box.right &&
        y + BODY_HALF > box.top &&
        y - BODY_HALF < box.bottom;
      if (overlaps) boxes.push(box);
    }
    return boxes;
  }

  /** The tiles that a player at this position overlaps. */
  private tilesUnder(x: number, y: number): [number, number][] {
    const tiles: [number, number][] = [];
    // The far edges are exclusive: touching a wall isn't overlapping it.
    const right = Math.ceil((x + BODY_HALF) / TILE_SIZE) - 1;
    const bottom = Math.ceil((y + BODY_HALF) / TILE_SIZE) - 1;
    for (let ty = toTile(y - BODY_HALF); ty <= bottom; ty++) {
      for (let tx = toTile(x - BODY_HALF); tx <= right; tx++) {
        tiles.push([tx, ty]);
      }
    }
    return tiles;
  }

  /** Returns whether the bullet is still flying. */
  private stepBullet(bullet: Bullet, events: SimEvent[]): boolean {
    const { explosive } = WEAPONS[bullet.weapon];
    // In small steps, so that bullets can't jump over a thin prop.
    for (let i = 0; i < BULLET_SUBSTEPS; i++) {
      bullet.x += (bullet.vx * DT) / BULLET_SUBSTEPS;
      bullet.y += (bullet.vy * DT) / BULLET_SUBSTEPS;
      const npc = this.npcTouching(bullet);
      const loose = this.looseBarrels.find((b) => Math.hypot(b.x - bullet.x, b.y - bullet.y) <= LOOSE_BARREL.radius + 1);
      if (explosive) {
        const prop = this.propTouching(bullet);
        const blocked = prop !== undefined && PROP_TYPES[prop.kind].solid;
        if (npc || loose || blocked || this.world.isSolid(toTile(bullet.x), toTile(bullet.y))) {
          this.explode(bullet.x, bullet.y, events);
          return false;
        }
      } else if (this.bulletHitsTile(bullet, events) || this.bulletHitsProp(bullet, events)) {
        return false;
      } else if (loose) {
        loose.hp -= WEAPONS[bullet.weapon].damage; // and it explodes this tick if there's none left
        return false;
      } else if (npc) {
        // They run from where the shot came from.
        const { damage } = WEAPONS[bullet.weapon];
        this.damageNpc(npc, damage, bullet.x - bullet.vx, bullet.y - bullet.vy, events);
        return false;
      }
    }
    if (--bullet.life > 0) return true;
    if (explosive) this.explode(bullet.x, bullet.y, events);
    return false;
  }

  private npcTouching({ x, y }: Bullet): Npc | undefined {
    const { halfWidth, above, below } = NPC_HITBOX;
    return this.npcs.find((n) => Math.abs(x - n.x) <= halfWidth && y >= n.y - above && y <= n.y + below);
  }

  /** Damages everything in range. Walls don't shield what's behind them. */
  private explode(x: number, y: number, events: SimEvent[]): void {
    events.push({ type: 'explosion', x, y });
    const damageAt = (distance: number) => (distance <= BLAST.coreRadius ? BLAST.coreDamage : BLAST.damage);
    for (const npc of this.npcs) {
      const distance = Math.hypot(npc.x - x, npc.y - y);
      if (distance <= BLAST.radius) this.damageNpc(npc, damageAt(distance), x, y, events);
      else if (distance <= BLAST.radius * SCARE_RANGE) frighten(npc, x, y);
    }
    for (const barrel of this.looseBarrels) {
      if (Math.hypot(barrel.x - x, barrel.y - y) <= BLAST.radius) barrel.ticksLeft = Math.min(barrel.ticksLeft, BARREL_FUSE_TICKS);
    }
    for (let ty = toTile(y - BLAST.radius); ty <= toTile(y + BLAST.radius); ty++) {
      for (let tx = toTile(x - BLAST.radius); tx <= toTile(x + BLAST.radius); tx++) {
        const centreX = (tx + 0.5) * TILE_SIZE;
        const centreY = (ty + 0.5) * TILE_SIZE;
        const distance = Math.hypot(centreX - x, centreY - y);
        if (distance > BLAST.radius) continue;
        const damage = damageAt(distance);
        this.damageTile(tx, ty, damage, events);
        const prop = this.world.propAt(tx, ty);
        if (prop) this.damageProp(prop, damage, centreX, centreY, events, BARREL_FUSE_TICKS);
      }
    }
  }

  private damageTile(tx: number, ty: number, amount: number, events: SimEvent[]): void {
    const tile = this.world.get(tx, ty);
    const result = this.world.damage(tx, ty, amount);
    if (result === 'damaged') events.push({ type: 'tileDamaged', tx, ty, tile });
    if (result !== 'destroyed') return;
    events.push({ type: 'tileDestroyed', tx, ty, tile });
    // A sconce falls along with its wall.
    const prop = this.world.propAt(tx, ty);
    if (prop) this.damageProp(prop, prop.hp, (tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE, events);
  }

  /** `x` and `y` are where the debris should come from, and `fuseTicks` how long a barrel takes to go off. */
  private damageProp(prop: Prop, amount: number, x: number, y: number, events: SimEvent[], fuseTicks = 0): void {
    if (prop.kind === 'bedFoot') prop = this.world.propAt(prop.tx, prop.ty - 1) ?? prop;
    const destroyed = this.world.damageProp(prop, amount) === 'destroyed';
    events.push({ type: destroyed ? 'propDestroyed' : 'propDamaged', id: prop.id, kind: prop.kind, x, y });
    if (destroyed && prop.kind === 'outhouse') {
      this.releaseGas((prop.tx + 0.5) * TILE_SIZE, (prop.ty + 0.5) * TILE_SIZE, 'outhouse', events);
    }
    const foot = destroyed && prop.kind === 'bed' ? this.world.propAt(prop.tx, prop.ty + 1) : undefined;
    if (foot?.kind === 'bedFoot') {
      this.world.removeProp(foot);
      events.push({ type: 'propDestroyed', id: foot.id, kind: foot.kind, x: (foot.tx + 0.5) * TILE_SIZE, y: (foot.ty + 0.5) * TILE_SIZE });
    }
    if (prop.kind !== 'barrel') return;
    if (destroyed) {
      this.fuses.push({ x: (prop.tx + 0.5) * TILE_SIZE, y: (prop.ty + 0.5) * TILE_SIZE, ticksLeft: fuseTicks });
    } else if (!prop.on && this.rng() < PIERCE_CHANCE) {
      this.pierceBarrel(prop, x, y, events);
    } else if (!prop.on) {
      prop.on = true;
      this.burningBarrels.push({ prop, ticksLeft: BARREL_BURN_TICKS });
    }
  }

  private bulletHitsTile(bullet: Bullet, events: SimEvent[]): boolean {
    const tx = toTile(bullet.x);
    const ty = toTile(bullet.y);
    if (!this.world.isSolid(tx, ty)) return false;
    const sconce = this.world.propAt(tx, ty);
    if (sconce && !isBehind(sconce, { x: bullet.x - bullet.vx, y: bullet.y - bullet.vy })) {
      this.damageProp(sconce, WEAPONS[bullet.weapon].damage, bullet.x, bullet.y, events);
      return true;
    }
    events.push({ type: 'bulletHit', x: bullet.x, y: bullet.y, tile: this.world.get(tx, ty) });
    this.damageTile(tx, ty, WEAPONS[bullet.weapon].damage, events);
    return true;
  }

  /** Returns whether the prop stopped the bullet. */
  private bulletHitsProp(bullet: Bullet, events: SimEvent[]): boolean {
    const prop = this.propTouching(bullet);
    if (!prop || prop.id === bullet.lastPropId) return false;
    bullet.lastPropId = prop.id;
    this.damageProp(prop, WEAPONS[bullet.weapon].damage, bullet.x, bullet.y, events);
    return PROP_TYPES[prop.kind].solid;
  }

  private propTouching({ x, y }: { x: number; y: number }): Prop | undefined {
    const prop = this.world.propAt(toTile(x), toTile(y));
    if (!prop) return undefined;
    const box = propBox(prop);
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? prop : undefined;
  }
}

/** Whether a position is on the wrong side of a wall to get at the sconce on it. */
function isBehind({ kind, tx, ty, facing }: Prop, { x, y }: { x: number; y: number }): boolean {
  if (kind !== 'sconce') return false;
  const { dx, dy } = facingStep(facing);
  return (x - (tx + 0.5) * TILE_SIZE) * dx + (y - (ty + 0.5) * TILE_SIZE) * dy <= 0;
}

function propBox(prop: Prop): Box {
  const { halfWidth, halfHeight } = PROP_TYPES[prop.kind];
  const x = (prop.tx + 0.5) * TILE_SIZE;
  const y = (prop.ty + 0.5) * TILE_SIZE;
  return { left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight };
}
