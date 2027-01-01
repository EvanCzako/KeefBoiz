import { generateMap } from './generate';
import {
  frighten,
  giveUp,
  notice,
  watchForPlayers,
  NPC_HITBOX,
  NPC_PANIC_SPEED,
  NPC_WALK_SPEED,
  spawnVillagers,
  think,
  type Npc,
  type Surroundings,
} from './npcs';
import { canSee, distanceBetween, tileOf, type Spot } from './navigate';
import { FAINT_TICKS, fullHealth, recover, type Health } from './health';
import { createRng, type Rng } from './rng';
import { footKind, isBench, isFoot, otherHalf, facingStep, isSwitchable, PROP_TYPES, stopsShots, type Prop, type PropKind } from './props';
import { healthy, stepSickness, type Sickness } from './sickness';
import { BARREL_BURN_TICKS, BARREL_FUSE_TICKS, BLAST, CHAINSAW, FISTS, GAS, LOOSE_BARREL, PIERCE_CHANCE, WEAPON_ORDER, WEAPONS, type WeaponKind } from './weapons';
import { isClosedDoor, isOpenDoor, isWindow, Tile, TILE_SIZE, type World } from './world';

// The game rules. Nothing in src/sim may import Phaser or touch the DOM: that
// is what lets a co-op host (or a server, or a test) run the same code.

export const TICK_RATE = 60;
const DT = 1 / TICK_RATE;

const PLAYER_SPEED = 110; // px/s
const BODY_HALF = 5; // half the collision box of players and npcs, px
const MUZZLE_DISTANCE = 8;
const REACH = 24; // from the player's centre to the middle of the thing they're using, px
const AIM_PREFERENCE = 3; // px closer that something seems for being aimed at
const STEP_CLEAR = 1; // how far from a chair or bed they stand on getting up, px
const SEATED_THROW_DISTANCE = 7.5; // far enough to clear their own chair, but not reach a wall, px
const WADING_SPEED = 0.45; // as a fraction of walking speed
const RETCHING_SPEED = 0.3; // how fast players can still shuffle along, as a fraction
const QUEASY_NPC_SPEED = 0.6;
const GRENADE_FRICTION = 0.965; // speed kept each tick
const GRENADE_BOUNCE = 0.5; // speed kept on hitting a wall
const STUCK_TICKS = 20; // how long npcs push at something before trying another way
const SHORTCUT_STOPS = 6; // how far ahead along their route npcs look for a straight line
const SHORTCUT_EVERY = 8; // ticks
const CLEAR_STEP = 4; // px
// How far away npcs hear things, in px. They notice noises from further off if they can see what made them.
const EXPLOSION_NOISE = BLAST.radius * 3;
const SHOT_NOISE = 8 * TILE_SIZE;
const SAW_NOISE = 6 * TILE_SIZE;
const SEEN_FURTHER = 1.6;
// Things they only notice by seeing them
const VIOLENCE_SIGHT = 7 * TILE_SIZE;
const BARREL_SIGHT = 5 * TILE_SIZE;
const GAS_SIGHT = 2 * TILE_SIZE; // from its edge
const PLANS_PER_TICK = 1; // escapes worked out by npcs
const LOOK_EVERY = 6; // ticks, for things that go on for a while
const BULLET_SUBSTEPS = 3;
const LONG_AGO = -1000; // ticks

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

export interface Player extends Health {
  id: number;
  x: number;
  y: number;
  aim: number;
  weapon: WeaponKind;
  cooldown: number;
  /** Whether fire was held last tick, and when it was last pressed, for spotting double taps. */
  wasFiring: boolean;
  pressedAt: number;
  /** Whether their chainsaw is running. */
  sawing: boolean;
  /** Ticks until they have another chainsaw, after throwing one. */
  sawBackIn: number;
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
  /** The player whose doing it is, if anyone's. */
  ownerId: number | null;
  x: number;
  y: number;
  vx: number; // px per tick
  vy: number;
  ticksLeft: number;
}

/** A barrel with a hole in its side, careering about until it explodes. */
export interface LooseBarrel {
  id: number;
  /** The player whose doing it is, if anyone's. */
  ownerId: number | null;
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

/** A chainsaw spinning through the air, or lying where it stopped. */
export interface ThrownSaw {
  id: number;
  /** The player whose doing it is, if anyone's. */
  ownerId: number | null;
  x: number;
  y: number;
  vx: number; // px per tick
  vy: number;
  ticksLeft: number;
  isBloody: boolean;
  /** Everyone and everything it's already cut on its way through. */
  hitIds: number[];
}

export const isResting = ({ vx, vy }: ThrownSaw) => vx === 0 && vy === 0;

export interface GasCloud {
  id: number;
  /** The player whose doing it is, if anyone's. */
  ownerId: number | null;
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
  | { type: 'playerHurt' | 'playerFainted'; id: number; x: number; y: number }
  /** `culprit` is the id of the player whose doing it is, if anyone's. */
  | { type: 'npcHurt' | 'npcDied'; id: number; x: number; y: number; culprit: number | null }
  | { type: 'gasReleased'; x: number; y: number; from: 'fish' | 'outhouse' }
  | { type: 'punched'; playerId: number; landed: boolean }
  /** A chainsaw went through someone, cutting in the direction of `angle`. `playerId` is null if it was thrown. */
  | { type: 'sawed'; x: number; y: number; angle: number; killed: boolean; playerId: number | null }
  /** `facing` is in radians. */
  | { type: 'vomited'; x: number; y: number; facing: number }
  | { type: 'explosion'; x: number; y: number; culprit: number | null }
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
  thrownSaws: ThrownSaw[] = [];
  looseBarrels: LooseBarrel[] = [];
  /** Ones still standing. */
  private burningBarrels: { prop: Prop; ticksLeft: number; ownerId: number | null }[] = [];
  /** Barrels that have burst and are about to explode. */
  private fuses: { x: number; y: number; ticksLeft: number; ownerId: number | null }[] = [];
  /** The player whose doing it is, whatever is happening at the moment. Npcs fear only those who have done something. */
  private culprit: number | null = null;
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
      wasFiring: false,
      pressedAt: LONG_AGO,
      sawing: false,
      sawBackIn: 0,
      sickness: healthy(),
      seat: null,
      ...fullHealth(),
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
    for (const player of this.players) this.blame(player.id, () => this.stepPlayer(player, inputs.get(player.id), events));
    this.stepGas(events);
    const around = this.surroundings();
    for (const npc of this.npcs) this.stepNpc(npc, around, events);
    this.grenades = this.grenades.filter((grenade) => this.blame(grenade.ownerId, () => this.stepGrenade(grenade, events)));
    this.thrownSaws = this.thrownSaws.filter((saw) => this.blame(saw.ownerId, () => this.stepThrownSaw(saw, events)));
    this.bullets = this.bullets.filter((bullet) => this.blame(bullet.ownerId, () => this.stepBullet(bullet, events)));
    this.stepBarrels(events);
    this.alertNpcs(events);
    return events;
  }

  /** Whatever happens during `act` is this player's doing, along with anything that it sets off later. */
  private blame<T>(culprit: number | null, act: () => T): T {
    const before = this.culprit;
    this.culprit = culprit;
    const result = act();
    this.culprit = before;
    return result;
  }

  private stepPlayer(player: Player, input: PlayerInput | undefined, events: SimEvent[]): void {
    player.sawing = false;
    if (player.sawBackIn > 0) player.sawBackIn--;
    if (player.faintTicks > 0) {
      this.stepFainted(player);
      return;
    }
    recover(player);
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
      player.pressedAt = LONG_AGO;
    }
    player.aim = input.aim;

    const pressed = input.fire && !player.wasFiring;
    const doubleTapped = pressed && this.tick - player.pressedAt <= CHAINSAW.doubleTapTicks;
    if (pressed) player.pressedAt = doubleTapped ? LONG_AGO : this.tick;
    player.wasFiring = input.fire;
    if (player.weapon === 'chainsaw') {
      if (input.fire && !retching && !this.isLyingDown(player)) this.useChainsaw(player, doubleTapped, events);
      return;
    }

    if (input.fire && player.cooldown === 0 && !retching && !this.isLyingDown(player)) {
      const weapon = WEAPONS[player.weapon];
      player.cooldown = weapon.cooldownTicks;
      if (player.weapon === 'fists') {
        events.push({ type: 'punched', playerId: player.id, landed: this.punch(player, events) });
        return;
      }
      const dx = Math.cos(input.aim);
      const dy = Math.sin(input.aim);
      if (weapon.thrown) {
        // From the player's own position, which is never inside a wall, though it can be inside a chair.
        const reach = player.seat ? SEATED_THROW_DISTANCE : 0;
        const x = player.x + dx * reach;
        const y = player.y + dy * reach;
        const speed = weapon.speed * DT;
        this.grenades.push({ id: this.nextId++, ownerId: player.id, x, y, vx: dx * speed, vy: dy * speed, ticksLeft: weapon.lifeTicks });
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
        // Someone on a bench can shoot across the other half of it.
        lastPropId: this.besideOnBench(player)?.id ?? 0,
      });
      events.push({ type: 'shot', weapon: player.weapon, playerId: player.id, x, y, angle: input.aim });
    }
  }

  /** Hits the first thing in reach, and returns whether there was one. Walls are too tough to damage, other than glass. */
  private punch(player: Player, events: SimEvent[]): boolean {
    const { damage } = WEAPONS.fists;
    const [dx, dy] = [Math.cos(player.aim), Math.sin(player.aim)];
    const ownSeat = [player.seat?.propId, this.besideOnBench(player)?.id];
    for (const along of FISTS.reach) {
      const at = { x: player.x + dx * along, y: player.y + dy * along };
      const [tx, ty] = [toTile(at.x), toTile(at.y)];
      if (this.world.isSolid(tx, ty)) {
        const sconce = this.world.propAt(tx, ty);
        if (sconce && !isBehind(sconce, player)) this.damageProp(sconce, damage, at.x, at.y, events);
        else if (isWindow(this.world.get(tx, ty))) this.damageTile(tx, ty, damage, events);
        return true;
      }
      const npc = this.npcTouching(at);
      if (npc) {
        this.damageNpc(npc, damage, player, events);
        this.moveBody(npc, dx * FISTS.shove, dy * FISTS.shove, false);
        return true;
      }
      const loose = this.looseBarrels.find((b) => Math.hypot(b.x - at.x, b.y - at.y) <= LOOSE_BARREL.radius + 1);
      if (loose) {
        loose.hp -= damage;
        return true;
      }
      const prop = this.propTouching(at);
      if (!prop || ownSeat.includes(prop.id)) continue;
      this.damageProp(prop, damage, at.x, at.y, events);
      return true;
    }
    return false;
  }

  private useChainsaw(player: Player, isThrow: boolean, events: SimEvent[]): void {
    // Still waiting for a new one, or slowed by the last weapon.
    if (player.sawBackIn > 0 || player.cooldown > CHAINSAW.cutTicks) return;
    const { aim } = player;
    const [dx, dy] = [Math.cos(aim), Math.sin(aim)];
    if (isThrow) {
      const { speed, lifeTicks, cooldownTicks } = WEAPONS.chainsaw;
      const reach = player.seat ? SEATED_THROW_DISTANCE : 0;
      const [x, y] = [player.x + dx * reach, player.y + dy * reach];
      const [vx, vy] = [dx * speed * DT, dy * speed * DT];
      this.thrownSaws.push({ id: this.nextId++, ownerId: player.id, x, y, vx, vy, ticksLeft: lifeTicks, isBloody: false, hitIds: [] });
      player.sawBackIn = cooldownTicks;
      events.push({ type: 'shot', weapon: 'chainsaw', playerId: player.id, x, y, angle: aim });
      return;
    }

    player.sawing = true;
    if (player.cooldown > 0) return;
    player.cooldown = CHAINSAW.cutTicks;
    // Along the blade, until something solid stops it. Each thing is cut once.
    const cut = new Set<number>();
    for (const along of CHAINSAW.blade) {
      const at = { x: player.x + dx * along, y: player.y + dy * along };
      if (this.cutTile(at, CHAINSAW.damage, player, events)) return;
      const npc = this.npcTouching(at);
      if (npc && !cut.has(npc.id)) {
        cut.add(npc.id);
        this.sawNpc(npc, CHAINSAW.damage, aim, player, player.id, events);
      }
      const loose = this.looseBarrels.find((b) => Math.hypot(b.x - at.x, b.y - at.y) <= LOOSE_BARREL.radius + 1);
      if (loose && !cut.has(loose.id)) {
        cut.add(loose.id);
        loose.hp -= CHAINSAW.damage;
      }
      const prop = this.propTouching(at);
      if (!prop) continue;
      // Props are numbered separately from everything else.
      if (!cut.has(-prop.id)) this.damageProp(prop, CHAINSAW.damage, at.x, at.y, events);
      cut.add(-prop.id);
      if (PROP_TYPES[prop.kind].solid) return;
    }
  }

  /** Cuts the wall here, or the sconce on it. Returns whether there was one. */
  private cutTile({ x, y }: { x: number; y: number }, damage: number, from: { x: number; y: number }, events: SimEvent[]): boolean {
    const [tx, ty] = [toTile(x), toTile(y)];
    if (!this.world.isSolid(tx, ty)) return false;
    const sconce = this.world.propAt(tx, ty);
    if (sconce && !isBehind(sconce, from)) {
      this.damageProp(sconce, damage, x, y, events);
      return true;
    }
    events.push({ type: 'bulletHit', x, y, tile: this.world.get(tx, ty) });
    this.damageTile(tx, ty, damage, events);
    return true;
  }

  private sawNpc(npc: Npc, damage: number, angle: number, from: { x: number; y: number }, playerId: number | null, events: SimEvent[]): void {
    this.damageNpc(npc, damage, from, events);
    events.push({ type: 'sawed', x: npc.x, y: npc.y, angle, killed: npc.hp <= 0, playerId });
  }

  /** Cuts through whatever it can, and bounces off the rest. Returns whether it's still there. */
  private stepThrownSaw(saw: ThrownSaw, events: SimEvent[]): boolean {
    if (--saw.ticksLeft <= 0) return false;
    if (isResting(saw)) return true;
    const { damage } = WEAPONS.chainsaw;
    /** Whether something is in the way, even after being cut. */
    const blocked = (x: number, y: number): boolean => {
      if (this.cutTile({ x, y }, damage, saw, events)) return this.world.isSolid(toTile(x), toTile(y));
      const prop = this.propTouching({ x, y });
      if (!prop) return false;
      const { solid } = PROP_TYPES[prop.kind];
      if (!solid && saw.hitIds.includes(-prop.id)) return false;
      saw.hitIds.push(-prop.id);
      this.damageProp(prop, damage, x, y, events);
      return solid && prop.hp > 0;
    };
    // One axis at a time, to know which way to bounce.
    if (blocked(saw.x + saw.vx, saw.y)) saw.vx *= -CHAINSAW.bounce;
    else saw.x += saw.vx;
    if (blocked(saw.x, saw.y + saw.vy)) saw.vy *= -CHAINSAW.bounce;
    else saw.y += saw.vy;

    const angle = Math.atan2(saw.vy, saw.vx);
    for (const target of [...this.npcs, ...this.looseBarrels]) {
      if (Math.hypot(target.x - saw.x, target.y - saw.y) > CHAINSAW.radius || saw.hitIds.includes(target.id)) continue;
      saw.hitIds.push(target.id);
      if (!('sickness' in target)) {
        target.hp -= damage;
        continue;
      }
      saw.isBloody = true;
      this.sawNpc(target, damage, angle, { x: saw.x - saw.vx * 4, y: saw.y - saw.vy * 4 }, null, events);
    }

    saw.vx *= CHAINSAW.friction;
    saw.vy *= CHAINSAW.friction;
    if (Math.hypot(saw.vx, saw.vy) < CHAINSAW.restSpeed) saw.vx = saw.vy = 0;
    return true;
  }

  /** They come round at the spawn, so long as a friend is still on their feet to carry on the level. */
  private stepFainted(player: Player): void {
    player.faintTicks++;
    if (this.ticksUntilUp(player) > 0 || this.players.every((p) => p.faintTicks > 0)) return;
    Object.assign(player, this.spawn, fullHealth());
  }

  /** How long until someone who has fainted is up again, or the level restarts. */
  ticksUntilUp({ faintTicks }: Player): number {
    const everyone = this.players.map((player) => player.faintTicks);
    // If nobody's left standing, wait for the last of them to finish falling over.
    return FAINT_TICKS - (everyone.includes(0) ? faintTicks : Math.min(...everyone));
  }

  /** Whether everyone has fainted, and it's time to restart the level. */
  get isOver(): boolean {
    return this.players.length > 0 && this.players.every((player) => player.faintTicks >= FAINT_TICKS);
  }

  private damagePlayer(player: Player, amount: number, events: SimEvent[]): void {
    if (player.faintTicks > 0) return;
    player.hp = Math.max(0, player.hp - amount);
    player.unhurtTicks = 0;
    if (player.hp === 0) {
      if (player.seat) this.standUp(player, 0, 0);
      player.faintTicks = 1;
      player.sickness = healthy();
    }
    events.push({ type: player.hp > 0 ? 'playerHurt' : 'playerFainted', id: player.id, x: player.x, y: player.y });
  }

  /** Makes anyone in a cloud ill, and moves along the illness of anyone who has been. */
  private stepGas(events: SimEvent[]): void {
    this.gasClouds = this.gasClouds.filter((cloud) => --cloud.ticksLeft > 0);
    const cloudAt = ({ x, y }: { x: number; y: number }) =>
      this.gasClouds.find((cloud) => Math.hypot(cloud.x - x, cloud.y - y) <= gasRadius(cloud));

    for (const player of this.players) {
      if (player.faintTicks > 0) continue;
      const { vomited, hurt } = stepSickness(player.sickness, cloudAt(player) !== undefined, this.rng);
      if (vomited) events.push({ type: 'vomited', x: player.x, y: player.y, facing: player.aim });
      if (hurt) this.damagePlayer(player, 1, events);
    }
    for (const npc of this.npcs) {
      const cloud = cloudAt(npc);
      const { vomited, hurt } = stepSickness(npc.sickness, cloud !== undefined, this.rng);
      if (vomited) events.push({ type: 'vomited', x: npc.x, y: npc.y, facing: npc.facing });
      if (cloud && !npc.isPanicking && npc.reactTicks === 0) frighten(npc, cloud, cloud.ownerId, this.rng);
      if (hurt) this.blame(cloud?.ownerId ?? null, () => this.damageNpc(npc, 1, null, events));
    }
  }

  /** Returns whether the grenade is still waiting to go off. */
  private stepGrenade(grenade: Grenade, events: SimEvent[]): boolean {
    const blocked = (x: number, y: number) => {
      const tx = toTile(x);
      const ty = toTile(y);
      // Fish go straight through glass, unless it's reinforced.
      if (isWindow(this.world.get(tx, ty)) && this.world.get(tx, ty) !== Tile.SteelWindow) this.damageTile(tx, ty, 99, events);
      const prop = this.propTouching({ x, y });
      return this.world.isSolid(tx, ty) || (prop !== undefined && PROP_TYPES[prop.kind].solid && !isBench(prop.kind));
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
    this.gasClouds.push({ id: this.nextId++, ownerId: this.culprit, x, y, ticksLeft: GAS.lifeTicks });
    events.push({ type: 'gasReleased', x, y, from });
  }

  /** Explosions here can light more fuses, for later ticks. */
  private stepBarrels(events: SimEvent[]): void {
    this.burningBarrels = this.burningBarrels.filter((barrel) => {
      const { prop } = barrel;
      if (prop.hp <= 0) return false; // already gone
      if (--barrel.ticksLeft > 0) return true;
      this.blame(barrel.ownerId, () =>
        this.damageProp(prop, prop.hp, (prop.tx + 0.5) * TILE_SIZE, (prop.ty + 0.5) * TILE_SIZE, events),
      );
      return false;
    });

    this.looseBarrels = this.looseBarrels.filter((barrel) => {
      if (barrel.hp > 0 && --barrel.ticksLeft > 0) {
        this.blame(barrel.ownerId, () => this.moveLooseBarrel(barrel, events));
        return true;
      }
      this.blame(barrel.ownerId, () => this.explode(barrel.x, barrel.y, events));
      return false;
    });

    const due = this.fuses.filter((fuse) => fuse.ticksLeft-- <= 0);
    this.fuses = this.fuses.filter((fuse) => !due.includes(fuse));
    for (const { x, y, ownerId } of due) this.blame(ownerId, () => this.explode(x, y, events));
  }

  /** `x` and `y` are where the shot went in. */
  private pierceBarrel(prop: Prop, x: number, y: number, events: SimEvent[]): void {
    const centre = { x: (prop.tx + 0.5) * TILE_SIZE, y: (prop.ty + 0.5) * TILE_SIZE };
    const heading = Math.atan2(centre.y - y, centre.x - x);
    this.world.removeProp(prop);
    events.push({ type: 'barrelPierced', id: prop.id });
    const { hp } = prop;
    this.looseBarrels.push({ id: this.nextId++, ownerId: this.culprit, ...centre, vx: 0, vy: 0, heading, spin: 0, hp, ticksLeft: BARREL_BURN_TICKS });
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
    for (const player of this.players) if (player.faintTicks === 0 && hits(player)) this.damagePlayer(player, hitDamage, events);
    for (const npc of this.npcs) if (hits(npc)) this.damageNpc(npc, hitDamage, barrel, events);

    if (!bounced) return;
    // Knocked off course, roughly the way it's now going.
    barrel.heading = Math.atan2(barrel.vy, barrel.vx) + (this.rng() - 0.5);
    barrel.spin = (this.rng() - 0.5) * 2 * maxSpin;
  }

  private surroundings(): Surroundings {
    const hazards = this.gasClouds.map((cloud) => ({ x: cloud.x, y: cloud.y, radius: gasRadius(cloud) + TILE_SIZE }));
    return { world: this.world, rng: this.rng, npcs: this.npcs, players: this.players.filter((player) => player.faintTicks === 0), plansLeft: PLANS_PER_TICK, hazards };
  }

  private stepNpc(npc: Npc, around: Surroundings, events: SimEvent[]): void {
    if (npc.sickness.retchTicks > 0) return; // too busy
    think(npc, around);
    if (npc.route.length > 0) this.followRoute(npc, events);
    this.shutDoorBehind(npc, events);
  }

  private followRoute(npc: Npc, events: SimEvent[]): void {
    const { route } = npc;
    // Routes go from tile to tile, so straighten them out wherever there's room.
    if ((this.tick + npc.id) % SHORTCUT_EVERY === 0) {
      for (let i = Math.min(route.length - 1, SHORTCUT_STOPS); i > 0; i--) {
        if (!this.isClearWalk(npc, route[i])) continue;
        route.splice(0, i);
        break;
      }
    }
    const next = route[0];
    const distance = distanceBetween(npc, next);
    const { tx, ty } = tileOf(next);
    if (isClosedDoor(this.world.get(tx, ty)) && distance <= REACH) {
      this.toggleDoor(tx, ty, events);
    }

    const health = npc.sickness.nauseaTicks > 0 ? QUEASY_NPC_SPEED : 1;
    const stride = Math.min(distance, (npc.isPanicking ? NPC_PANIC_SPEED : NPC_WALK_SPEED) * health * DT);
    if (distance > 0) {
      const { x, y } = npc;
      npc.facing = Math.atan2(next.y - y, next.x - x);
      this.moveBody(npc, ((next.x - x) / distance) * stride, ((next.y - y) / distance) * stride, false);
      npc.stuckTicks = Math.hypot(npc.x - x, npc.y - y) < stride * 0.5 ? npc.stuckTicks + 1 : 0;
    }
    if (distanceBetween(npc, next) < 0.5) route.shift();
    if (npc.stuckTicks < STUCK_TICKS) return;
    npc.stuckTicks = 0;
    giveUp(npc);
  }

  /** Npcs shut any door they go through. */
  private shutDoorBehind(npc: Npc, events: SimEvent[]): void {
    const { tx, ty } = tileOf(npc);
    if (isOpenDoor(this.world.get(tx, ty))) {
      npc.door = { tx, ty };
      return;
    }
    const { door } = npc;
    if (!door || this.isDoorBlocked(door.tx, door.ty)) return;
    npc.door = null;
    // Leave it for anyone who's right behind them.
    const isNeeded = this.npcs.some(
      (other) =>
        other !== npc &&
        other.route.slice(0, 3).some((stop) => toTile(stop.x) === door.tx && toTile(stop.y) === door.ty),
    );
    if (!isNeeded && isOpenDoor(this.world.get(door.tx, door.ty))) this.toggleDoor(door.tx, door.ty, events);
  }

  private toggleDoor(tx: number, ty: number, events: SimEvent[]): void {
    this.world.toggleDoor(tx, ty);
    events.push({ type: 'doorToggled', tx, ty });
  }

  /** Whether an npc could walk straight from one place to another. */
  private isClearWalk(from: Spot, to: Spot): boolean {
    const steps = Math.ceil(distanceBetween(from, to) / CLEAR_STEP);
    for (let i = 1; i <= steps; i++) {
      const [x, y] = [from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps];
      if (this.obstaclesAt(x, y, false).length > 0) return false;
    }
    return true;
  }

  /** Lets npcs know about anything dangerous that they can see or hear. */
  private alertNpcs(events: SimEvent[]): void {
    const around = this.surroundings();
    if (this.tick % LOOK_EVERY === 0) for (const npc of this.npcs) watchForPlayers(npc, around);
    for (const { x, y, range, culprit, isSilent, id } of this.alarms(events)) {
      for (const npc of this.npcs) {
        if (npc.id === id) continue; // it happened to them, so they know
        const distance = distanceBetween(npc, { x, y });
        const isHeard = !isSilent && distance <= range;
        if (!isHeard && distance > (isSilent ? range : range * SEEN_FURTHER)) continue;
        if (isHeard || canSee(this.world, npc, { x, y })) notice(npc, { x, y }, culprit, around);
      }
    }
  }

  private *alarms(events: SimEvent[]): Iterable<Spot & { range: number; culprit: number | null; isSilent?: boolean; id?: number }> {
    for (const event of events) {
      if (event.type === 'explosion') yield { x: event.x, y: event.y, range: EXPLOSION_NOISE, culprit: event.culprit };
      else if (event.type === 'shot' && !WEAPONS[event.weapon].thrown) yield { x: event.x, y: event.y, range: SHOT_NOISE, culprit: event.playerId };
      else if (event.type === 'npcHurt' || event.type === 'npcDied') {
        yield { x: event.x, y: event.y, range: VIOLENCE_SIGHT, culprit: event.culprit, isSilent: true, id: event.id };
      }
    }
    if (this.tick % LOOK_EVERY !== 0) return;
    for (const { id, x, y, sawing } of this.players) if (sawing) yield { x, y, range: SAW_NOISE, culprit: id };
    for (const saw of this.thrownSaws) if (!isResting(saw)) yield { x: saw.x, y: saw.y, range: SAW_NOISE, culprit: saw.ownerId };
    for (const { x, y, ownerId } of this.looseBarrels) yield { x, y, range: BARREL_SIGHT, culprit: ownerId, isSilent: true };
    for (const { prop, ownerId } of this.burningBarrels) {
      const [x, y] = [(prop.tx + 0.5) * TILE_SIZE, (prop.ty + 0.5) * TILE_SIZE];
      yield { x, y, range: BARREL_SIGHT, culprit: ownerId, isSilent: true };
    }
    for (const cloud of this.gasClouds) {
      yield { x: cloud.x, y: cloud.y, range: gasRadius(cloud) + GAS_SIGHT, culprit: cloud.ownerId, isSilent: true };
    }
  }

  /** They run from `from`, unless it's null because they're only ill. */
  private damageNpc(npc: Npc, amount: number, from: Spot | null, events: SimEvent[]): void {
    npc.hp -= amount;
    if (npc.hp > 0) {
      if (from) frighten(npc, from, this.culprit, this.rng);
    } else {
      this.npcs = this.npcs.filter((other) => other !== npc);
    }
    events.push({ type: npc.hp > 0 ? 'npcHurt' : 'npcDied', id: npc.id, x: npc.x, y: npc.y, culprit: this.culprit });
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
    if (player.seat || player.faintTicks > 0) return null;
    let nearest: Interactable | null = null;
    let nearestScore = Infinity;
    const reachTiles = Math.ceil(REACH / TILE_SIZE);
    const px = toTile(player.x);
    const py = toTile(player.y);
    for (let ty = py - reachTiles; ty <= py + reachTiles; ty++) {
      for (let tx = px - reachTiles; tx <= px + reachTiles; tx++) {
        const dx = (tx + 0.5) * TILE_SIZE - player.x;
        const dy = (ty + 0.5) * TILE_SIZE - player.y;
        const distance = Math.hypot(dx, dy);
        // Between things about as close as each other, choose the one they're aiming at.
        const towards = distance > 0 ? (dx * Math.cos(player.aim) + dy * Math.sin(player.aim)) / distance : 1;
        const score = distance - towards * AIM_PREFERENCE;
        if (distance > REACH || score >= nearestScore) continue;
        const tile = this.world.get(tx, ty);
        const prop = this.world.propAt(tx, ty);
        const seat = this.seatAt(tx, ty);
        if ((isClosedDoor(tile) || isOpenDoor(tile)) && !this.isDoorBlocked(tx, ty)) {
          nearest = { type: 'door', tx, ty };
        } else if (prop && isSwitchable(prop.kind)) {
          nearest = { type: 'switch', prop };
        } else if (seat && !this.players.some((p) => p.seat?.propId === seat.id)) {
          nearest = { type: 'seat', prop: seat };
        } else {
          continue;
        }
        nearestScore = score;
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
      this.toggleDoor(target.tx, target.ty, events);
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

  /** Whatever can be sat or lain in here, given either end of a bed or bath. */
  private seatAt(tx: number, ty: number): Prop | undefined {
    const prop = this.world.propAt(tx, ty);
    if (!prop) return undefined;
    if (isFoot(prop.kind)) return this.world.propAt(tx, ty - 1);
    return prop.kind === 'chair' || prop.kind === 'toilet' || isBench(prop.kind) || footKind(prop.kind) ? prop : undefined;
  }

  /** The other half of the bench they're on, if they're on one. */
  private besideOnBench({ seat }: Player): Prop | undefined {
    const bench = seat && this.chairOf(seat);
    return bench && isBench(bench.kind) ? this.otherHalfOf(bench) : undefined;
  }

  private otherHalfOf(prop: Prop): Prop | undefined {
    const half = otherHalf(prop);
    const other = half && this.world.propAt(half.tx, half.ty);
    return other?.kind === half?.kind ? other : undefined;
  }

  /** In a bed or bath, where they can't use weapons. */
  isLyingDown({ seat }: Player): boolean {
    const kind = seat && this.chairOf(seat)?.kind;
    return !!kind && footKind(kind) !== undefined;
  }

  /** The chair, toilet, bench, bed or bath someone is in, unless it's been destroyed. */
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
   * sitting or lying, beside whatever they're on. That's the way they're pushing, or as
   * near to it as there's room for. If they aren't pushing, it's where they came from.
   */
  standingSpot({ x, y, seat }: Player, moveX = 0, moveY = 0): { x: number; y: number } {
    if (!seat) return { x, y };
    const kind = this.chairOf(seat)?.kind ?? 'chair';
    const { halfWidth, halfHeight } = PROP_TYPES[kind];
    const aside = halfWidth + BODY_HALF + STEP_CLEAR;
    const above = -(halfHeight + BODY_HALF + STEP_CLEAR);
    // Beds and baths are two tiles long, and can be left from beside either one.
    const ways = footKind(kind)
      ? [[0, TILE_SIZE - above], [-aside, 0], [aside, 0], [-aside, TILE_SIZE], [aside, TILE_SIZE], [0, above]]
      : [[0, -above], [0, above], [aside, 0], [-aside, 0], [aside, -above], [-aside, -above], [aside, above], [-aside, above]];
    const from = { x: seat.fromX, y: seat.fromY };
    const isPushing = moveX !== 0 || moveY !== 0;
    if (isPushing) {
      const along = ([dx, dy]: number[]) => (dx * moveX + dy * moveY) / Math.hypot(dx, dy);
      ways.sort((a, b) => along(b) - along(a));
    }
    const spots = ways.map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
    if (!isPushing) spots.unshift(from);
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
        const blocked = prop !== undefined && prop.id !== bullet.lastPropId && PROP_TYPES[prop.kind].solid;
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
        const shooter = this.players.find((player) => player.id === bullet.ownerId);
        this.damageNpc(npc, damage, shooter ?? { x: bullet.x - bullet.vx * DT, y: bullet.y - bullet.vy * DT }, events);
        return false;
      }
    }
    if (--bullet.life > 0) return true;
    if (explosive) this.explode(bullet.x, bullet.y, events);
    return false;
  }

  private npcTouching({ x, y }: { x: number; y: number }): Npc | undefined {
    const { halfWidth, above, below } = NPC_HITBOX;
    return this.npcs.find((n) => Math.abs(x - n.x) <= halfWidth && y >= n.y - above && y <= n.y + below);
  }

  /** Damages everything in range. Walls don't shield what's behind them. */
  private explode(x: number, y: number, events: SimEvent[]): void {
    events.push({ type: 'explosion', x, y, culprit: this.culprit });
    const damageAt = (distance: number) => (distance <= BLAST.coreRadius ? BLAST.coreDamage : BLAST.damage);
    for (const npc of this.npcs) {
      const distance = Math.hypot(npc.x - x, npc.y - y);
      if (distance <= BLAST.radius) this.damageNpc(npc, damageAt(distance), { x, y }, events);
    }
    for (const player of this.players) {
      const distance = Math.hypot(player.x - x, player.y - y);
      if (distance <= BLAST.radius) this.damagePlayer(player, damageAt(distance), events);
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
    if (isFoot(prop.kind)) prop = this.world.propAt(prop.tx, prop.ty - 1) ?? prop;
    const destroyed = this.world.damageProp(prop, amount) === 'destroyed';
    events.push({ type: destroyed ? 'propDestroyed' : 'propDamaged', id: prop.id, kind: prop.kind, x, y });
    if (destroyed && prop.kind === 'outhouse') {
      this.releaseGas((prop.tx + 0.5) * TILE_SIZE, (prop.ty + 0.5) * TILE_SIZE, 'outhouse', events);
    }
    const half = destroyed ? this.otherHalfOf(prop) : undefined;
    if (half) {
      this.world.removeProp(half);
      events.push({ type: 'propDestroyed', id: half.id, kind: half.kind, x: (half.tx + 0.5) * TILE_SIZE, y: (half.ty + 0.5) * TILE_SIZE });
    }
    if (prop.kind !== 'barrel') return;
    if (destroyed) {
      this.fuses.push({ x: (prop.tx + 0.5) * TILE_SIZE, y: (prop.ty + 0.5) * TILE_SIZE, ticksLeft: fuseTicks, ownerId: this.culprit });
    } else if (!prop.on && this.rng() < PIERCE_CHANCE) {
      this.pierceBarrel(prop, x, y, events);
    } else if (!prop.on) {
      prop.on = true;
      this.burningBarrels.push({ prop, ticksLeft: BARREL_BURN_TICKS, ownerId: this.culprit });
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
    return stopsShots(prop.kind);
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
