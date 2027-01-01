import { describe, expect, it } from 'vitest';
import type { GuestMessage, HostMessage, Link } from '../src/net/protocol';
import { GuestSession, HostSession } from '../src/net/sessions';
import type { PlayerInput } from '../src/sim/simulation';
import { Tile, TILE_SIZE } from '../src/sim/world';

const idle: PlayerInput = { moveX: 0, moveY: 0, aim: 0, fire: false, interact: false, switchWeapon: false };

/** Two connected links that copy messages, as a network would. */
function connect(): [Link, Link] {
  const make = (other: () => Link): Link => ({
    send: (message: HostMessage | GuestMessage) => other().onMessage(structuredClone(message)),
    close: () => {},
    onMessage: () => {},
    onClose: () => {},
  });
  const a: Link = make(() => b);
  const b: Link = make(() => a);
  return [a, b];
}

function play(host: HostSession) {
  const [hostLink, guestLink] = connect();
  const joined: GuestSession[] = [];
  guestLink.onMessage = (data) => {
    const message = data as HostMessage;
    if (message.type === 'welcome') joined.push(new GuestSession(guestLink, message));
    if (message.type === 'tick') joined.at(-1)!.receive(message);
  };
  host.addGuest(hostLink);
  return { joined, hostLink, guestLink, guest: joined[0] };
}

/** What both players should agree on. Positions of npcs are rounded to two decimals on the way. */
const state = ({ sim }: HostSession | GuestSession) => ({
  tiles: Array.from({ length: 96 * 96 }, (_, i) => [sim.world.get(i % 96, Math.floor(i / 96)), sim.world.getHp(i % 96, Math.floor(i / 96))]),
  props: [...sim.world.props].map(({ id, hp, on }) => [id, hp, on]),
  players: sim.players,
  bullets: sim.bullets,
  grenades: sim.grenades,
  looseBarrels: sim.looseBarrels,
  thrownSaws: sim.thrownSaws,
  gasClouds: sim.gasClouds,
  npcs: sim.npcs.map((npc) => [npc.id, npc.hp, Math.round(npc.x * 100), npc.sickness.retchTicks]),
});

/** Lets the guest catch up with everything sent so far. */
function catchUp(host: HostSession, guest: GuestSession): void {
  for (let i = 0; i < 3; i++) host.advance(idle);
  const { tick } = host.sim;
  for (let i = 0; i < 100 && guest.sim.tick < tick; i++) guest.advance(idle);
  expect(guest.sim.tick).toBe(tick);
}

describe('co-op', () => {
  it('gives a late guest the map as it is now, then keeps it up to date', () => {
    const host = new HostSession(42);
    const rampage = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        host.advance({ ...idle, aim: i / 20, fire: true, moveX: Math.cos(i / 90), moveY: Math.sin(i / 90), switchWeapon: i % 100 === 99, interact: i % 30 === 0 });
      }
    };
    rampage(700);
    const { guest } = play(host);
    expect(guest.sim.world.get(0, 0)).toBe(Tile.Bedrock);
    expect(state(guest).tiles).toEqual(state(host).tiles);
    expect(state(guest).props).toEqual(state(host).props);

    rampage(700);
    catchUp(host, guest);
    expect(state(guest)).toEqual(state(host));
  });

  it('lets the guest move and act through the host', () => {
    const host = new HostSession(1);
    const { guest } = play(host);
    const { x } = guest.me;
    const theirs = host.sim.players[1];
    // Two inputs between ticks: the tap in the first must still count, once.
    guest.advance({ ...idle, moveX: 1, switchWeapon: true });
    guest.advance({ ...idle, moveX: 1 });
    for (let i = 0; i < 3; i++) host.advance(idle);
    expect(theirs.x).toBeGreaterThan(x);
    expect(theirs.weapon).toBe('rocketLauncher');
    catchUp(host, guest);
    expect(guest.me).toEqual(theirs);
    expect(host.me.weapon).toBe('gun');
  });

  it('stops a guest who goes quiet, and ignores nonsense from them', () => {
    const host = new HostSession(1);
    const { guest, hostLink } = play(host);
    const theirs = host.sim.players[1];
    for (let i = -3; i <= 3; i++) host.sim.world.set(Math.floor(theirs.x / TILE_SIZE) + i, Math.floor(theirs.y / TILE_SIZE), Tile.Floor);
    guest.advance({ ...idle, moveX: 1 });
    for (let i = 0; i < 20; i++) host.advance(idle);
    const { x, y } = theirs;
    for (const bad of [null, 'hi', {}, { type: 'input' }, { type: 'input', input: { ...idle, moveX: NaN } }]) hostLink.onMessage(bad);
    for (let i = 0; i < 20; i++) host.advance(idle);
    expect(theirs).toMatchObject({ x, y });
  });

  it('shows the guest who has fainted, and restarts the same map for both', () => {
    const host = new HostSession(1);
    const { guest, joined } = play(host);
    const kinds = new Set<string>();
    for (const player of host.sim.players) Object.assign(player, { hp: 1 });
    host.sim.looseBarrels.push({ id: -1, ownerId: null, x: host.me.x, y: host.me.y, vx: 0, vy: 0, heading: 0, spin: 0, hp: 0, ticksLeft: 1 });
    for (let i = 0; i < 300 && !guest.sim.isOver; i++) {
      if (!host.sim.isOver) host.advance(idle);
      for (const { type } of guest.advance(idle)) kinds.add(type);
    }
    expect(kinds).toContain('playerFainted');
    expect(host.sim.isOver).toBe(true);
    expect(guest.me.hp).toBe(0);
    const again = host.newMap(host.sim.seed);
    expect(joined.at(-1)!.sim.seed).toBe(1);
    expect([again.me.hp, joined.at(-1)!.me.hp]).toEqual([10, 10]);
  });

  it('takes the guest along to a new map, and lets them leave', () => {
    const host = new HostSession(1);
    const { joined } = play(host);
    const next = host.newMap(2);
    expect(joined).toHaveLength(2);
    expect(joined[1].sim.seed).toBe(2);
    expect(joined[1].newMap()).toBeNull();
    next.removeGuest();
    expect(next.sim.players).toEqual([next.me]);
    expect(next.hasGuest).toBe(false);
  });
});
