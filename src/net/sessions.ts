import { Simulation, type Player, type PlayerInput, type SimEvent } from '../sim/simulation';
import {
  applyChanges,
  applySnapshot,
  changesFrom,
  changesSinceStart,
  readInput,
  takeSnapshot,
  type HostMessage,
  type Link,
} from './protocol';

/** One player's way into a game, wherever the simulation is really running. */
export interface Session {
  readonly sim: Simulation;
  readonly me: Player;
  /** Call once per tick. */
  advance(input: PlayerInput): SimEvent[];
  /** Moves everyone to a new map. Null if that isn't up to this player. */
  newMap(seed: number): Session | null;
}

const IDLE = { moveX: 0, moveY: 0, fire: false, interact: false, switchWeapon: false };
const INPUT_EXPIRES_TICKS = 15; // so that a guest who goes quiet doesn't keep walking

interface Guest {
  link: Link;
  player: Player;
  input: PlayerInput;
  inputAge: number; // ticks
}

/** Runs the simulation here, for one player or for a guest as well. */
export class HostSession implements Session {
  readonly sim: Simulation;
  readonly me: Player;
  private guest: Guest | null = null;

  constructor(seed: number) {
    this.sim = new Simulation(seed);
    this.me = this.sim.addPlayer();
  }

  get hasGuest(): boolean {
    return this.guest !== null;
  }

  /** Brings a guest in next to the host. */
  addGuest(link: Link): void {
    const player = this.sim.addPlayer(this.sim.standingSpot(this.me));
    const guest: Guest = { link, player, input: { ...IDLE, aim: 0 }, inputAge: 0 };
    this.guest = guest;
    link.onMessage = (message) => {
      const input = readInput(message);
      if (!input) return;
      // Several can arrive between ticks. Don't lose a tap that was only in one of them.
      const unread = guest.inputAge === 0;
      for (const key of ['fire', 'interact', 'switchWeapon'] as const) input[key] ||= unread && guest.input[key];
      guest.input = input;
      guest.inputAge = 0;
    };
    link.send({
      type: 'welcome',
      seed: this.sim.seed,
      playerId: player.id,
      snapshot: takeSnapshot(this.sim),
      changes: changesSinceStart(this.sim),
    });
  }

  removeGuest(): void {
    if (this.guest) this.sim.removePlayer(this.guest.player.id);
    this.guest = null;
  }

  advance(input: PlayerInput): SimEvent[] {
    const inputs = new Map([[this.me.id, input]]);
    const { guest } = this;
    if (guest) {
      const { aim } = guest.input;
      if (guest.inputAge > INPUT_EXPIRES_TICKS) inputs.set(guest.player.id, { ...IDLE, aim });
      // Key presses count once, however long it is until the next message.
      else if (guest.inputAge > 0) inputs.set(guest.player.id, { ...guest.input, interact: false, switchWeapon: false });
      else inputs.set(guest.player.id, guest.input);
      guest.inputAge++;
    }
    const events = this.sim.step(inputs);
    guest?.link.send({ type: 'tick', snapshot: takeSnapshot(this.sim), changes: changesFrom(this.sim.world, events), events });
    return events;
  }

  newMap(seed: number): HostSession {
    const next = new HostSession(seed);
    if (this.guest) next.addGuest(this.guest.link);
    return next;
  }
}

// Ticks arrive unevenly, so the guest keeps a few in hand and plays them back at a steady rate.
const BUFFER_TICKS = 3;
const MAX_BUFFER_TICKS = 8;

type TickMessage = Extract<HostMessage, { type: 'tick' }>;

/** Shows a simulation that is running on the host's computer. */
export class GuestSession implements Session {
  readonly sim: Simulation;
  readonly me: Player;
  private readonly waiting: TickMessage[] = [];
  private buffering = true;

  constructor(
    private readonly link: Link,
    { seed, playerId, snapshot, changes }: Extract<HostMessage, { type: 'welcome' }>,
  ) {
    this.sim = new Simulation(seed);
    applySnapshot(this.sim, snapshot);
    applyChanges(this.sim.world, changes);
    const me = this.sim.players.find((player) => player.id === playerId);
    if (!me) throw new Error('The host sent a game without us in it');
    this.me = me;
  }

  receive(message: TickMessage): void {
    this.waiting.push(message);
  }

  advance(input: PlayerInput): SimEvent[] {
    this.link.send({ type: 'input', input });

    if (this.waiting.length === 0) this.buffering = true;
    else if (this.waiting.length >= BUFFER_TICKS) this.buffering = false;
    if (this.buffering) return [];

    // If we've fallen behind, such as after being in a hidden tab, skip ahead.
    const count = this.waiting.length > MAX_BUFFER_TICKS ? this.waiting.length - BUFFER_TICKS : 1;
    return this.waiting.splice(0, count).flatMap(({ snapshot, changes, events }) => {
      applySnapshot(this.sim, snapshot);
      applyChanges(this.sim.world, changes);
      return events;
    });
  }

  newMap(): null {
    return null;
  }
}
