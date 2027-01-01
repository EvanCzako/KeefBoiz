import type { Clearing } from './layout';
import { canSee, distanceBetween, explore, middleOf, tileOf, type Hazard, type Reach, type Spot } from './navigate';
import { randomInt, type Rng } from './rng';
import { healthy, type Sickness } from './sickness';
import type { Point, Rect } from './structures';
import { contains, isClosedDoor, isOpenDoor, isOutdoors, Tile, TILE_SIZE, type World } from './world';

/**
 * A neutral villager. They stroll about near home, and some have a house to go in
 * and out of. When something frightens them they run somewhere safe and hide. Until
 * `fearTicks` runs out, they also run from the players behind it on sight. Then they
 * go home.
 */
export interface Npc {
  id: number;
  x: number;
  y: number;
  facing: number; // radians
  hp: number;
  /** Where they're walking, one stop after another. */
  route: Spot[];
  /** How long they've been getting nowhere. */
  stuckTicks: number;
  ticksUntilDecision: number;
  /** Whether they're running away. */
  isPanicking: boolean;
  /** How much longer they'll be frightened, if nothing else happens. */
  fearTicks: number;
  /** The players they have reason to fear, each for a time of their own. Others are nothing to worry about. */
  fears: { playerId: number; ticksLeft: number }[];
  /** Until they start running from something they've noticed. */
  reactTicks: number;
  /** Until they can change their mind about where to run. */
  replanTicks: number;
  /** The last frightening thing they know of, and where it was when they chose where to run. */
  danger: Spot | null;
  fledFrom: Spot | null;
  /** The house they're hiding in, or running to. */
  refuge: Rect | null;
  /** A door to shut once they're out of the way of it. */
  door: Point | null;
  sickness: Sickness;
  /** The part of the map they belong to. */
  home: { x: number; y: number; radius: number }; // px
  /** Their own house, if they have one, until it's wrecked. They stay in or around it. */
  house: Rect | null;
}

export const NPC_MAX_HP = 5;
export const NPC_WALK_SPEED = 34; // px/s
export const NPC_PANIC_SPEED = 85;
/** What bullets can hit: the visible body, measured from the npc's position. */
export const NPC_HITBOX = { halfWidth: 6, above: 11, below: 5 };

const VILLAGERS_PER_CLEARING = [2, 4] as const;
const MIN_SPAWN_DISTANCE = 5; // tiles from where players start
const IDLE_CHANCE = 0.45;
const IDLE_TICKS = [50, 200] as const;
// Distances walked are in tiles
const MIN_STROLL = 2;
const MAX_STROLL = 9;
const MAX_STROLL_BY_HOUSE = 30; // enough to get round to the door
const MAX_WALK_HOME = 90;

const HOUSE_CHANCE = 0.6;
const MAX_RESIDENTS = 2; // per house
const STARTS_INSIDE_CHANCE = 0.5;
const STAY_IN_CHANCE = 0.7; // each time they move while in their house
const GO_IN_CHANCE = 0.5; // and while out of it
const INDOOR_IDLE_TICKS = [120, 400] as const;
const YARD = 5; // how far from their house they go, in tiles
const MIN_WALLS_LEFT = 0.7; // of a house, for it to still be a home

const REACT_TICKS = [5, 20] as const; // so that a crowd doesn't all move as one
const REPLAN_TICKS = 30;
const FEAR_TICKS = [540, 840] as const; // since they last saw a player, or anything else dangerous
const PLAYER_SIGHT = 11 * TILE_SIZE; // how far off they spot players they're afraid of
const FAR_ENOUGH = 20 * TILE_SIZE; // from every player they fear, to calm down early
const MAX_FLIGHT = 45; // tiles, counting extra for doors and hazards
const MAX_ESCAPE = 90; // the same, when the danger is in the house with them
const DANGER_RADIUS = 6 * TILE_SIZE; // how wide a berth they give it
const SAFE_DISTANCE = 7 * TILE_SIZE; // for hiding outdoors
const MIN_HOUSE_DISTANCE = 4 * TILE_SIZE;
const DANGER_MOVED = 3 * TILE_SIZE; // enough to think again
const TOO_CLOSE = 2.5 * TILE_SIZE; // even if it can't see them
const HOUSE_PREFERENCE = 15; // how much further they'd go for a house than for cover outdoors
const OWN_HOUSE_BONUS = 8; // tiles further they'd go for it
const BY_DOOR_COST = 4;
const IN_VIEW_COST = 8;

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
        route: [],
        stuckTicks: 0,
        ticksUntilDecision: randomInt(rng, 0, 120),
        isPanicking: false,
        fearTicks: 0,
        fears: [],
        reactTicks: 0,
        replanTicks: 0,
        danger: null,
        fledFrom: null,
        refuge: null,
        door: null,
        sickness: healthy(),
        home: {
          x: (clearing.tx + 0.5) * TILE_SIZE,
          y: (clearing.ty + 0.5) * TILE_SIZE,
          radius: clearing.radius * TILE_SIZE,
        },
        house: null,
      });
    }
  }
  for (const npc of npcs) if (rng() < HOUSE_CHANCE) moveIn(npc, npcs, world, rng, playerSpawn);
  return npcs;
}

/** Gives an npc a house in their part of the map, if there's one with room. */
function moveIn(npc: Npc, npcs: readonly Npc[], world: World, rng: Rng, playerSpawn: Point): void {
  const vacant = world.buildings.filter((house) => {
    if (distanceBetween(aroundHouse(house), npc.home) > npc.home.radius) return false;
    return npcs.filter((other) => other.house === house).length < MAX_RESIDENTS;
  });
  if (vacant.length === 0) return;
  npc.house = vacant[randomInt(rng, 0, vacant.length - 1)];
  const spots = floorOf(world, npc.house).filter((tile) => {
    if (world.propAt(tile.tx, tile.ty) || isByDoor(world, tile)) return false;
    if (Math.hypot(tile.tx - playerSpawn.tx, tile.ty - playerSpawn.ty) < MIN_SPAWN_DISTANCE) return false;
    return npcs.every((other) => distanceBetween(other, middleOf(tile)) >= TILE_SIZE);
  });
  if (spots.length > 0 && rng() < STARTS_INSIDE_CHANCE) Object.assign(npc, middleOf(spots[randomInt(rng, 0, spots.length - 1)]));
}

type SomePlayer = Spot & { id: number };

/** What villagers need to know to make up their minds. */
export interface Surroundings {
  world: World;
  rng: Rng;
  npcs: readonly Npc[];
  /** Those on their feet. */
  players: readonly SomePlayer[];
  /** How many more of them can work out an escape this tick. It's slow, so the rest wait a moment. */
  plansLeft: number;
  /** Such as clouds of gas. */
  hazards: readonly Hazard[];
}

/** Makes up an npc's mind, mostly by giving them a route. Call once per tick, before moving them. */
export function think(npc: Npc, around: Surroundings): void {
  const { rng, players } = around;
  if (npc.fearTicks > 0) npc.fearTicks--;
  if (npc.fears.length > 0) npc.fears = npc.fears.filter((fear) => --fear.ticksLeft > 0);
  if (npc.replanTicks > 0) npc.replanTicks--;
  if (npc.reactTicks > 1) npc.reactTicks--;
  else if (npc.reactTicks === 1 && around.plansLeft > 0) {
    npc.reactTicks = 0;
    flee(npc, around);
  }

  if (npc.isPanicking) {
    if (npc.route.length === 0) {
      if (npc.reactTicks === 0) hide(npc);
    } else if (npc.replanTicks === 0 && around.plansLeft > 0 && isHeadingForDanger(npc)) flee(npc, around);
    return;
  }
  if (npc.danger) {
    // Hiding, or about to run.
    if (npc.fearTicks > 0 && (npc.reactTicks > 0 || !isFarFromDanger(npc, players))) return;
    npc.fearTicks = 0;
    npc.fears = [];
    npc.refuge = null;
    npc.danger = null;
    npc.ticksUntilDecision = 0;
  }
  if (npc.route.length > 0 || npc.ticksUntilDecision-- > 0) return;
  if (rng() >= IDLE_CHANCE && stroll(npc, around)) return;
  const { tx, ty } = tileOf(npc);
  const isIndoors = npc.house !== null && contains(npc.house, tx, ty);
  const [shortest, longest] = isIndoors ? INDOOR_IDLE_TICKS : IDLE_TICKS;
  npc.ticksUntilDecision = randomInt(rng, shortest, longest);
}

/** For when something dangerous happens that an npc can see or hear. `culprit` is the id of the player behind it, if any. */
export function notice(npc: Npc, danger: Spot, culprit: number | null, { world, rng }: Surroundings): void {
  const wasAfraid = npc.fearTicks > 0;
  alarm(npc, danger, culprit, rng);
  if (npc.isPanicking || npc.reactTicks > 0) return; // already on it
  // If they're hiding, stay put unless it has found them.
  if (wasAfraid && !isFoundBy(npc, danger, world) && distanceBetween(npc, danger) > TOO_CLOSE) return;
  npc.reactTicks = randomInt(rng, ...REACT_TICKS);
}

/** Npcs run from any player they can see that they have reason to fear. */
export function watchForPlayers(npc: Npc, around: Surroundings): void {
  const seen = fearedInSight(npc, around).sort((a, b) => distanceBetween(npc, b) - distanceBetween(npc, a));
  if (seen.length === 0) return;
  for (const player of seen) alarm(npc, player, player.id, around.rng); // the nearest last, as it's the one to run from
  if (npc.isPanicking || npc.reactTicks > 0 || npc.replanTicks > 0) return;
  // Being looked at through a window is no reason to leave a house.
  if (seen.some((player) => isFoundBy(npc, player, around.world))) npc.reactTicks = 1;
}

const isAfraidOf = ({ fears }: Npc, player: SomePlayer) => fears.some(({ playerId }) => playerId === player.id);

const fearedInSight = (npc: Npc, { world, players }: Surroundings): SomePlayer[] =>
  players.filter(
    (player) => isAfraidOf(npc, player) && distanceBetween(npc, player) <= PLAYER_SIGHT && canSee(world, npc, player),
  );

/** Starts their fear again from now, and with it their fear of whoever was behind this. */
function alarm(npc: Npc, danger: Spot, culprit: number | null, rng: Rng): void {
  const ticks = randomInt(rng, ...FEAR_TICKS);
  npc.danger = { x: danger.x, y: danger.y };
  npc.fearTicks = Math.max(npc.fearTicks, ticks);
  if (culprit === null) return;
  const fear = npc.fears.find(({ playerId }) => playerId === culprit);
  if (fear) fear.ticksLeft = Math.max(fear.ticksLeft, ticks);
  else npc.fears.push({ playerId: culprit, ticksLeft: ticks });
}

/** Whether something has got to where they're hiding. */
function isFoundBy(npc: Npc, danger: Spot, world: World): boolean {
  const { tx, ty } = tileOf(danger);
  return npc.refuge ? contains(npc.refuge, tx, ty) : canSee(world, npc, danger);
}

const isFarFromDanger = (npc: Npc, players: readonly SomePlayer[]): boolean =>
  players.every((player) => !isAfraidOf(npc, player) || distanceBetween(npc, player) >= FAR_ENOUGH) &&
  (!npc.danger || distanceBetween(npc, npc.danger) >= SAFE_DISTANCE);

/** For when an npc is hurt, or in real trouble. They run at once. */
export function frighten(npc: Npc, danger: Spot, culprit: number | null, rng: Rng): void {
  alarm(npc, danger, culprit, rng);
  npc.reactTicks = 1;
}

/** For when an npc can't get any further along their route. */
export function giveUp(npc: Npc): void {
  npc.route = [];
  npc.ticksUntilDecision = 0;
  if (npc.isPanicking) npc.reactTicks = 1;
}

/** Whether whatever they're running from has moved towards where they're going. */
function isHeadingForDanger({ danger, fledFrom, route, refuge }: Npc): boolean {
  if (!danger || !fledFrom) return false;
  const { tx, ty } = tileOf(danger);
  if (refuge && contains(refuge, tx, ty)) return true;
  if (distanceBetween(danger, fledFrom) < DANGER_MOVED) return false;
  const isAhead = route.slice(0, 4).some((stop) => distanceBetween(stop, danger) < TOO_CLOSE);
  return isAhead || distanceBetween(route[route.length - 1], danger) < SAFE_DISTANCE;
}

/** Picks somewhere safe and starts running there: a house if there's one handy, or else anywhere out of sight. */
function flee(npc: Npc, around: Surroundings): void {
  const { world, npcs, hazards } = around;
  around.plansLeft--;
  const danger = npc.danger ?? npc;
  const seen = fearedInSight(npc, around);
  // Usually the danger is one of the players.
  const threats = seen.some((player) => distanceBetween(player, danger) < TILE_SIZE) ? seen : [danger, ...seen];
  // Trapped in a house with it, they have to be bolder to get out.
  const start = tileOf(npc);
  const building = world.buildingAt(start.tx, start.ty);
  const isTrapped = building !== undefined && threats.some((threat) => contains(building, tileOf(threat).tx, tileOf(threat).ty));
  const berth = isTrapped ? TOO_CLOSE : DANGER_RADIUS;
  const reach = explore(world, start, {
    maxCost: isTrapped ? MAX_ESCAPE : MAX_FLIGHT,
    opensDoors: true,
    hazards: [...hazards, ...threats.map(({ x, y }) => ({ x, y, radius: berth }))],
    // They can dodge round someone in a room, but not squeeze past them in a doorway.
    blocked: seen.map(tileOf).filter(({ tx, ty }) => isOpenDoor(world.get(tx, ty))),
  });
  const others = npcs.filter((other) => other !== npc);
  const taken = others.map((other): Spot => other.route[other.route.length - 1] ?? other);
  const isFree = (tile: Point): boolean => {
    const middle = middleOf(tile);
    if (world.propAt(tile.tx, tile.ty) || hazards.some((h) => distanceBetween(h, middle) < h.radius)) return false;
    return taken.every((spot) => distanceBetween(spot, middle) >= TILE_SIZE);
  };

  const house = bestHidingPlace(world, reach, threats, npc.house, isFree);
  const cover = reach.tiles.find(
    (tile) =>
      isOutdoors(world.get(tile.tx, tile.ty)) &&
      threats.every((threat) => distanceBetween(middleOf(tile), threat) >= SAFE_DISTANCE) &&
      isFree(tile) &&
      !threats.some((threat) => canSee(world, middleOf(tile), threat)),
  );
  let goal: Point | undefined = cover;
  npc.refuge = null;
  if (house && house.cost <= (cover?.cost ?? Infinity) + HOUSE_PREFERENCE) {
    goal = house.tile;
    npc.refuge = house.building;
  }
  // Nowhere to hide, so just get away.
  const fromThreats = (tile: Point) => Math.min(...threats.map((threat) => distanceBetween(middleOf(tile), threat)));
  goal ??= reach.tiles.reduce((best, tile) => (fromThreats(tile) > fromThreats(best) ? tile : best));

  npc.route = reach.routeTo(goal);
  npc.fledFrom = { x: danger.x, y: danger.y };
  npc.isPanicking = true;
  npc.replanTicks = REPLAN_TICKS;
}

/** The best spot inside any house that would keep danger out. Their own is a little better than others. */
function bestHidingPlace(
  world: World,
  reach: Reach,
  threats: readonly Spot[],
  own: Rect | null,
  isFree: (tile: Point) => boolean,
): { building: Rect; tile: Point; cost: number } | undefined {
  let best: { building: Rect; tile: Point; cost: number } | undefined;
  for (const building of world.buildings) {
    if (threats.some((threat) => contains(building, tileOf(threat).tx, tileOf(threat).ty))) continue;
    const spots = floorOf(world, building).filter((tile) => reach.costTo(tile) < Infinity);
    if (spots.length === 0 || !isWhole(world, building)) continue;
    for (const tile of spots) {
      const middle = middleOf(tile);
      if (threats.some((threat) => distanceBetween(middle, threat) < MIN_HOUSE_DISTANCE) || !isFree(tile)) continue;
      // Away from the door, and out of view of the windows, if they can.
      let cost = reach.costTo(tile) + (isByDoor(world, tile) ? BY_DOOR_COST : 0) - (building === own ? OWN_HOUSE_BONUS : 0);
      if (best && cost >= best.cost) continue;
      if (threats.some((threat) => canSee(world, middle, threat))) cost += IN_VIEW_COST;
      if (!best || cost < best.cost) best = { building, tile, cost };
    }
  }
  return best;
}

/** Whether a house has no way in but its doors. */
const isWhole = (world: World, house: Rect) => edgeOf(house).every((tile) => isStanding(world, tile));

/** They've got to where they were running to, so they stay there, watching for danger, until their fear wears off. */
function hide(npc: Npc): void {
  npc.isPanicking = false;
  if (npc.danger) npc.facing = Math.atan2(npc.danger.y - npc.y, npc.danger.x - npc.x);
}

/** Sets off for somewhere near home, or inside it if they have a house. Returns whether there was anywhere to go. */
function stroll(npc: Npc, { world, rng, npcs }: Surroundings): boolean {
  if (npc.house && !isHabitable(world, npc.house)) npc.house = null;
  const { house } = npc;
  const home = house ? aroundHouse(house) : npc.home;
  const start = tileOf(npc);
  const building = world.buildingAt(start.tx, start.ty);
  const isInOwnHouse = house !== null && building === house;
  const hasStrayed = (building && !isInOwnHouse) || distanceBetween(npc, home) > home.radius;
  // They don't walk into other people's houses without a reason, but can always let themselves out.
  const wantsIndoors = house !== null && rng() < (isInOwnHouse ? STAY_IN_CHANCE : GO_IN_CHANCE);
  const reach = explore(world, start, {
    maxCost: hasStrayed ? MAX_WALK_HOME : house ? MAX_STROLL_BY_HOUSE : MAX_STROLL,
    opensDoors: wantsIndoors || building !== undefined,
  });

  if (house && wantsIndoors) {
    const spots = floorOf(world, house).filter((tile) => {
      const cost = reach.costTo(tile);
      if (cost < MIN_STROLL || cost === Infinity || world.propAt(tile.tx, tile.ty) || isByDoor(world, tile)) return false;
      return npcs.every((other) => other === npc || distanceBetween(other, middleOf(tile)) >= TILE_SIZE);
    });
    if (spots.length > 0) {
      npc.route = reach.routeTo(spots[randomInt(rng, 0, spots.length - 1)]);
      return true;
    }
  }

  const fromHome = (tile: Point) => distanceBetween(middleOf(tile), home);
  const choices = reach.tiles.filter(
    ({ tx, ty, cost }) => cost >= MIN_STROLL && isOutdoors(world.get(tx, ty)) && !world.propAt(tx, ty),
  );
  if (choices.length === 0) return false;
  const nearHome = choices.filter((tile) => fromHome(tile) < home.radius * 0.8);
  let goal: Point;
  if (nearHome.length === 0) goal = choices.reduce((best, tile) => (fromHome(tile) < fromHome(best) ? tile : best));
  // The nearest few if they have to go back, so that they don't all end up in one spot.
  else goal = nearHome[randomInt(rng, 0, Math.min(nearHome.length, hasStrayed ? 12 : Infinity) - 1)];
  npc.route = reach.routeTo(goal);
  return true;
}

/** Where someone with this house spends their time outdoors. */
function aroundHouse({ x, y, width, height }: Rect): Npc['home'] {
  return {
    x: (x + width / 2) * TILE_SIZE,
    y: (y + height / 2) * TILE_SIZE,
    radius: (Math.max(width, height) / 2 + YARD) * TILE_SIZE,
  };
}

/** Whether enough of a house's outer walls are left for anyone to want to live in it. */
export function isHabitable(world: World, house: Rect): boolean {
  const walls = edgeOf(house);
  return walls.filter((tile) => isStanding(world, tile)).length >= walls.length * MIN_WALLS_LEFT;
}

const isStanding = (world: World, { tx, ty }: Point) => world.isSolid(tx, ty) || isOpenDoor(world.get(tx, ty));

function edgeOf({ x, y, width, height }: Rect): Point[] {
  const edge: Point[] = [];
  for (let ty = y; ty < y + height; ty++) {
    for (let tx = x; tx < x + width; tx++) {
      if (tx === x || ty === y || tx === x + width - 1 || ty === y + height - 1) edge.push({ tx, ty });
    }
  }
  return edge;
}

/** The floor inside a house's outer walls. */
function floorOf(world: World, { x, y, width, height }: Rect): Point[] {
  const floor: Point[] = [];
  for (let ty = y + 1; ty < y + height - 1; ty++) {
    for (let tx = x + 1; tx < x + width - 1; tx++) if (world.get(tx, ty) === Tile.WoodFloor) floor.push({ tx, ty });
  }
  return floor;
}

function isByDoor(world: World, { tx, ty }: Point): boolean {
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
    const beside = world.get(tx + dx, ty + dy);
    return isClosedDoor(beside) || isOpenDoor(beside);
  });
}
