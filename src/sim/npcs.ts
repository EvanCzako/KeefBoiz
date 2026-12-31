import type { Clearing } from './layout';
import { randomInt, type Rng } from './rng';
import { healthy, type Sickness } from './sickness';
import type { Point } from './structures';
import { isOutdoors, TILE_SIZE, type World } from './world';

/** A neutral villager. They wander near home, and run away when hurt or frightened. */
export interface Npc {
  id: number;
  x: number;
  y: number;
  facing: number; // radians
  hp: number;
  /** The direction they're walking, as a unit vector, or zero when standing. */
  moveX: number;
  moveY: number;
  ticksUntilDecision: number;
  panicTicks: number;
  fleeAngle: number;
  sickness: Sickness;
  home: { x: number; y: number; radius: number }; // px
}

export const NPC_MAX_HP = 5;
export const NPC_WALK_SPEED = 34; // px/s
export const NPC_PANIC_SPEED = 85;
/** What bullets can hit: the visible body, measured from the npc's position. */
export const NPC_HITBOX = { halfWidth: 6, above: 11, below: 5 };

const VILLAGERS_PER_CLEARING = [2, 4] as const;
const MIN_SPAWN_DISTANCE = 5; // tiles from where players start
const PANIC_TICKS = 200;
const IDLE_CHANCE = 0.45;

export function spawnVillagers(
  world: World,
  rng: Rng,
  clearings: Clearing[],
  playerSpawn: Point,
  nextId: () => number,
): Npc[] {
  const npcs: Npc[] = [];
  for (const clearing of clearings) {
    let wanted = randomInt(rng, ...VILLAGERS_PER_CLEARING);
    for (let tries = 0; wanted > 0 && tries < 100; tries++) {
      const angle = rng() * Math.PI * 2;
      const distance = Math.sqrt(rng()) * clearing.radius * 0.8;
      const tx = Math.round(clearing.tx + Math.cos(angle) * distance);
      const ty = Math.round(clearing.ty + Math.sin(angle) * distance);
      if (!isOutdoors(world.get(tx, ty)) || world.propAt(tx, ty)) continue;
      if (Math.hypot(tx - playerSpawn.tx, ty - playerSpawn.ty) < MIN_SPAWN_DISTANCE) continue;
      wanted--;
      npcs.push({
        id: nextId(),
        x: (tx + 0.5) * TILE_SIZE,
        y: (ty + 0.5) * TILE_SIZE,
        facing: Math.PI / 2,
        hp: NPC_MAX_HP,
        moveX: 0,
        moveY: 0,
        ticksUntilDecision: randomInt(rng, 0, 120),
        panicTicks: 0,
        fleeAngle: 0,
        sickness: healthy(),
        home: {
          x: (clearing.tx + 0.5) * TILE_SIZE,
          y: (clearing.ty + 0.5) * TILE_SIZE,
          radius: clearing.radius * TILE_SIZE,
        },
      });
    }
  }
  return npcs;
}

/** Updates which way an npc wants to go. Call once per tick, before moving them. */
export function think(npc: Npc, rng: Rng): void {
  if (npc.panicTicks > 0 && --npc.panicTicks === 0) npc.ticksUntilDecision = 0; // calmed down
  if (npc.ticksUntilDecision-- > 0) return;

  if (npc.panicTicks > 0) {
    walk(npc, npc.fleeAngle + (rng() - 0.5) * 1.2);
    npc.ticksUntilDecision = randomInt(rng, 20, 45);
  } else if (rng() < IDLE_CHANCE) {
    npc.moveX = 0;
    npc.moveY = 0;
    npc.ticksUntilDecision = randomInt(rng, 50, 200);
  } else {
    const homeX = npc.home.x - npc.x;
    const homeY = npc.home.y - npc.y;
    const strayed = Math.hypot(homeX, homeY) > npc.home.radius;
    walk(npc, strayed ? Math.atan2(homeY, homeX) + (rng() - 0.5) : rng() * Math.PI * 2);
    npc.ticksUntilDecision = randomInt(rng, 40, 150);
  }
}

/** Call when something was in the way: try another direction, sooner if panicking. */
export function bumpedIntoSomething(npc: Npc, rng: Rng): void {
  if (npc.panicTicks > 0) {
    walk(npc, rng() * Math.PI * 2);
    npc.ticksUntilDecision = randomInt(rng, 10, 25);
  } else {
    npc.ticksUntilDecision = Math.min(npc.ticksUntilDecision, 8);
  }
}

/** Sends an npc running away from a point. */
export function frighten(npc: Npc, fromX: number, fromY: number): void {
  npc.fleeAngle = Math.atan2(npc.y - fromY, npc.x - fromX);
  npc.panicTicks = PANIC_TICKS;
  npc.ticksUntilDecision = 0;
}

function walk(npc: Npc, angle: number): void {
  npc.moveX = Math.cos(angle);
  npc.moveY = Math.sin(angle);
  npc.facing = Math.atan2(npc.moveY, npc.moveX);
}
