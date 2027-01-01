import { generateMap } from '../sim/generate';
import type { Npc } from '../sim/npcs';
import type { Bullet, GasCloud, Grenade, LooseBarrel, Player, PlayerInput, SimEvent, Simulation, ThrownSaw } from '../sim/simulation';
import type { Tile, World } from '../sim/world';

// What the host and guest say to each other. The host runs the only real
// simulation. The guest generates the same map from the seed, then keeps a copy
// up to date from these messages. No Phaser or networking code in here.

/** Two-way, reliable and in order. */
export interface Link {
  send(message: HostMessage | GuestMessage): void;
  close(): void;
  onMessage: (message: unknown) => void;
  onClose: () => void;
}

export type HostMessage =
  /** Starts a map, on joining and whenever the host makes a new one. */
  | { type: 'welcome'; seed: number; playerId: number; snapshot: Snapshot; changes: WorldChanges }
  | { type: 'tick'; snapshot: Snapshot; changes: WorldChanges; events: SimEvent[] }
  | { type: 'full' };

export type GuestMessage = { type: 'input'; input: PlayerInput };

type NpcState = [id: number, x: number, y: number, facing: number, hp: number, isPanicking: boolean, nausea: number, retch: number];

/** Everything that moves. Complete each time, so there's nothing to keep track of. */
export interface Snapshot {
  tick: number;
  players: Player[];
  npcs: NpcState[]; // packed, since there are a lot of them
  bullets: Bullet[];
  grenades: Grenade[];
  looseBarrels: LooseBarrel[];
  thrownSaws: ThrownSaw[];
  gasClouds: GasCloud[];
}

/** New values for the parts of the map that changed. */
export interface WorldChanges {
  tiles: [tx: number, ty: number, tile: Tile, hp: number][];
  props: [id: number, hp: number, on: boolean][]; // no hp left means it's gone
}

const round = (value: number) => Math.round(value * 100) / 100;

export function takeSnapshot(sim: Simulation): Snapshot {
  const { tick, players, bullets, grenades, looseBarrels, thrownSaws, gasClouds } = sim;
  const npcs = sim.npcs.map(
    ({ id, x, y, facing, hp, isPanicking, sickness }): NpcState =>
      [id, round(x), round(y), round(facing), hp, isPanicking, sickness.nauseaTicks, sickness.retchTicks],
  );
  // Copied, so that a message still waiting to be read doesn't change.
  return structuredClone({ tick, players, npcs, bullets, grenades, looseBarrels, thrownSaws, gasClouds });
}

/** Updates existing objects rather than replacing them, since views hold on to them. */
export function applySnapshot(sim: Simulation, snapshot: Snapshot): void {
  sim.tick = snapshot.tick;
  sim.players.splice(0, Infinity, ...merge(sim.players, snapshot.players));
  sim.bullets = merge(sim.bullets, snapshot.bullets);
  sim.grenades = merge(sim.grenades, snapshot.grenades);
  sim.looseBarrels = merge(sim.looseBarrels, snapshot.looseBarrels);
  sim.thrownSaws = merge(sim.thrownSaws, snapshot.thrownSaws);
  sim.gasClouds = merge(sim.gasClouds, snapshot.gasClouds);

  const npcs = new Map(sim.npcs.map((npc) => [npc.id, npc]));
  sim.npcs = snapshot.npcs.flatMap(([id, x, y, facing, hp, isPanicking, nauseaTicks, retchTicks]): Npc[] => {
    const npc = npcs.get(id);
    if (!npc) return [];
    Object.assign(npc.sickness, { nauseaTicks, retchTicks });
    return [Object.assign(npc, { x, y, facing, hp, isPanicking })];
  });
}

function merge<T extends { id: number }>(existing: T[], incoming: T[]): T[] {
  const byId = new Map(existing.map((thing) => [thing.id, thing]));
  return incoming.map((thing) => Object.assign(byId.get(thing.id) ?? thing, thing));
}

/** The parts of the map that a tick's events say were changed. */
export function changesFrom(world: World, events: SimEvent[]): WorldChanges {
  const changes: WorldChanges = { tiles: [], props: [] };
  for (const event of events) {
    switch (event.type) {
      case 'tileDamaged':
      case 'tileDestroyed':
      case 'doorToggled':
        changes.tiles.push([event.tx, event.ty, world.get(event.tx, event.ty), world.getHp(event.tx, event.ty)]);
        break;
      case 'propDamaged':
      case 'propDestroyed':
      case 'barrelPierced':
      case 'propToggled': {
        const prop = world.propById(event.id);
        changes.props.push([event.id, prop?.hp ?? 0, prop?.on ?? false]);
        break;
      }
    }
  }
  return changes;
}

/** Everything that has changed since the map was generated. */
export function changesSinceStart({ world, seed }: Simulation): WorldChanges {
  const changes: WorldChanges = { tiles: [], props: [] };
  const original = generateMap(seed).world;
  for (let ty = 0; ty < world.height; ty++) {
    for (let tx = 0; tx < world.width; tx++) {
      const tile = world.get(tx, ty);
      const hp = world.getHp(tx, ty);
      if (tile !== original.get(tx, ty) || hp !== original.getHp(tx, ty)) changes.tiles.push([tx, ty, tile, hp]);
    }
  }
  for (const { id, hp, on } of original.props) {
    const prop = world.propById(id);
    if (prop?.hp !== hp || prop.on !== on) changes.props.push([id, prop?.hp ?? 0, prop?.on ?? false]);
  }
  return changes;
}

export function applyChanges(world: World, { tiles, props }: WorldChanges): void {
  for (const [tx, ty, tile, hp] of tiles) world.set(tx, ty, tile, hp);
  for (const [id, hp, on] of props) {
    const prop = world.propById(id);
    if (!prop) continue;
    prop.on = on;
    if (hp !== prop.hp) world.damageProp(prop, prop.hp - hp);
  }
}

/** Checks a guest's message, since it comes from another computer. */
export function readInput(message: unknown): PlayerInput | null {
  const { type, input } = (message ?? {}) as Partial<GuestMessage>;
  if (type !== 'input' || !input) return null;
  const { moveX, moveY, aim } = input;
  if (![moveX, moveY, aim].every(Number.isFinite)) return null;
  const clamp = (value: number) => Math.max(-1, Math.min(1, value));
  return {
    moveX: clamp(moveX),
    moveY: clamp(moveY),
    aim,
    fire: input.fire === true,
    interact: input.interact === true,
    switchWeapon: input.switchWeapon === true,
  };
}
