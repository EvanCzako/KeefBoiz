import { describe, expect, it } from 'vitest';
import { isNight } from '../src/sim/daylight';
import { generateMap } from '../src/sim/generate';
import { NPC_MAX_HP } from '../src/sim/npcs';
import { canSee } from '../src/sim/navigate';
import { FAINT_TICKS, PLAYER_MAX_HP } from '../src/sim/health';
import { isBench, otherHalf, facingStep, groundTile, isEquipment, isFence, isFurniture, isLamp, PROP_TYPES } from '../src/sim/props';
import { isResting, Simulation, type Player, type PlayerInput, type SimEvent } from '../src/sim/simulation';
import { BARREL_BURN_TICKS, BARREL_FUSE_TICKS, BLAST, CHAINSAW, WEAPON_ORDER, WEAPONS } from '../src/sim/weapons';
import { contains, isClosedDoor, isOutdoors, MAX_HP, Tile, TILE_SIZE, World } from '../src/sim/world';
import { createRng } from '../src/sim/rng';

const SEEDS = Array.from({ length: 100 }, (_, i) => i * 7919);
/** The map for one of SEEDS. Shared between tests, so only for reading. */
const maps = new Map(SEEDS.map((seed) => [seed, generateMap(seed)]));
const mapFor = (seed: number) => maps.get(seed)!;
const idle: PlayerInput = { moveX: 0, moveY: 0, aim: 0, fire: false, interact: false, switchWeapon: false };

const isSolidProp = (world: World, x: number, y: number) => {
  const prop = world.propAt(x, y);
  return prop !== undefined && PROP_TYPES[prop.kind].solid;
};

/** Somewhere anyone can walk without breaking anything or getting wet. */
const passable = (world: World, x: number, y: number) =>
  (world.isDryLand(x, y) || isClosedDoor(world.get(x, y))) && !isSolidProp(world, x, y);

function snapshot(world: World): string {
  let out = '';
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) out += world.get(x, y);
  return out;
}

/** Players start with their fists, but most tests are about shooting. */
function withGun(player: Player): Player {
  player.weapon = 'gun';
  return player;
}

describe('generateMap', () => {
  it('is reproducible from its seed', () => {
    expect(snapshot(generateMap(42).world)).toBe(snapshot(generateMap(42).world));
    expect(snapshot(generateMap(42).world)).not.toBe(snapshot(generateMap(43).world));
  });

  it('makes roomy, enclosed caves whose floor is all reachable from the spawn', () => {
    for (const seed of SEEDS) {
      const { world, spawn } = mapFor(seed);
      let floor = 0;
      for (let y = 0; y < world.height; y++) {
        for (let x = 0; x < world.width; x++) {
          if (passable(world, x, y)) floor++;
          if (x === 0 || y === 0 || x === world.width - 1 || y === world.height - 1) {
            expect(world.get(x, y)).toBe(Tile.Bedrock);
          }
        }
      }

      const seen = new Set([`${spawn.tx},${spawn.ty}`]);
      const queue = [[spawn.tx, spawn.ty]];
      for (const [x, y] of queue) {
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (!passable(world, nx, ny) || seen.has(`${nx},${ny}`)) continue;
          seen.add(`${nx},${ny}`);
          queue.push([nx, ny]);
        }
      }
      expect(seen.size, `seed ${seed}`).toBe(floor);
      expect(floor, `seed ${seed}`).toBeGreaterThan(world.width * world.height * 0.25);
    }
  });
});

describe('buildings', () => {
  it('are fully walled, with exactly one front door and sometimes windows, and some are large', () => {
    let large = 0;
    let small = 0;
    let windowed = 0;
    let windowless = 0;
    let brick = 0;
    let wooden = 0;
    for (const seed of SEEDS) {
      const { world, layout } = mapFor(seed);
      const { buildings } = layout;
      expect(buildings.length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      for (const { x, y, width, height } of buildings) {
        for (const size of [width, height]) {
          expect(size).toBeGreaterThanOrEqual(5);
          expect(size).toBeLessThanOrEqual(13);
        }
        if (Math.max(width, height) >= 9) large++;
        else small++;
        // Corners are always plain wall, so they show what the house is made of.
        const isWood = world.get(x, y) === Tile.WoodWall;
        const [wallTile, windowTile] = isWood ? [Tile.WoodWall, Tile.WoodWindow] : [Tile.Brick, Tile.Window];
        if (isWood) wooden++;
        else brick++;
        const count = { [wallTile]: 0, [windowTile]: 0, [Tile.Door]: 0 } as Record<number, number>;
        for (let ty = y; ty < y + height; ty++) {
          for (let tx = x; tx < x + width; tx++) {
            const wall = tx === x || ty === y || tx === x + width - 1 || ty === y + height - 1;
            if (wall) count[world.get(tx, ty)]++;
            else expect([Tile.WoodFloor, Tile.InnerDoor, wallTile]).toContain(world.get(tx, ty));
          }
        }
        expect(count[Tile.Door]).toBe(1);
        expect(count[wallTile] + count[windowTile] + 1).toBe(2 * (width + height) - 4);
        if (count[windowTile] > 0) windowed++;
        else windowless++;
      }
    }
    expect(windowed).toBeGreaterThan(windowless);
    expect(windowless).toBeGreaterThan(0);
    expect(wooden).toBeGreaterThan(brick / 2);
    expect(brick).toBeGreaterThan(wooden / 2);
    expect(large).toBeGreaterThan(small / 5);
    expect(small).toBeGreaterThan(large);
  });

  it('all start undamaged, with nothing growing in them', () => {
    for (const seed of SEEDS) {
      const { world, layout } = mapFor(seed);
      expect(world.buildings).toEqual(layout.buildings);
      for (const { x, y, width, height } of world.buildings) {
        for (let ty = y; ty < y + height; ty++) {
          for (let tx = x; tx < x + width; tx++) {
            const tile = world.get(tx, ty);
            expect(isOutdoors(tile), `seed ${seed}`).toBe(false);
            expect(world.getHp(tx, ty), `seed ${seed}`).toBe(MAX_HP[tile]);
            const prop = world.propAt(tx, ty);
            if (prop && prop.kind !== 'sconce') expect(isFurniture(prop.kind), `seed ${seed}`).toBe(true);
          }
        }
      }
    }
  });

  it('have closets only if they are large, each with one door to the main room', () => {
    let divided = 0;
    let undivided = 0;
    let twoRooms = 0;
    for (const seed of SEEDS) {
      const { world, layout } = mapFor(seed);
      for (const house of layout.buildings) {
        const rooms = world.rooms.filter((room) => contains(house, room.x, room.y));
        const isLarge = Math.max(house.width, house.height) >= 9;
        if (!isLarge) expect(rooms).toEqual([]);
        else if (rooms.length > 0) divided++;
        else undivided++;
        if (rooms.length === 2) twoRooms++;

        let innerDoors = 0;
        for (let ty = house.y + 1; ty < house.y + house.height - 1; ty++) {
          for (let tx = house.x + 1; tx < house.x + house.width - 1; tx++) {
            const inRoom = world.roomAt(tx, ty) !== undefined;
            if (inRoom) expect(world.get(tx, ty), `seed ${seed}`).toBe(Tile.WoodFloor);
            if (world.get(tx, ty) !== Tile.InnerDoor) continue;
            innerDoors++;
            const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]]
              .map(([dx, dy]) => [tx + dx, ty + dy])
              .filter(([x, y]) => world.get(x, y) === Tile.WoodFloor);
            expect(beside.filter(([x, y]) => world.roomAt(x, y)), `seed ${seed}`).toHaveLength(1);
            expect(beside.filter(([x, y]) => !world.roomAt(x, y)), `seed ${seed}`).toHaveLength(1);
          }
        }
        expect(innerDoors, `seed ${seed}`).toBe(rooms.length);
      }
    }
    expect(divided).toBeGreaterThan(undivided);
    expect(undivided).toBeGreaterThan(0);
    expect(twoRooms).toBeGreaterThan(0);
  });
});

describe('layout', () => {
  const maps = SEEDS.map(mapFor);

  it('gathers most buildings into clearings, but not all of them', () => {
    let inside = 0;
    let outside = 0;
    for (const { layout } of maps) {
      expect(layout.clearings.length).toBeGreaterThanOrEqual(2);
      for (const { x, y, width, height } of layout.buildings) {
        const clustered = layout.clearings.some(
          (c) => Math.hypot(x + width / 2 - c.tx, y + height / 2 - c.ty) <= c.radius,
        );
        if (layout.rows.some((row) => row.houses.some((house) => house.x === x && house.y === y))) continue; // see below
        if (clustered) inside++;
        else outside++;
      }
    }
    expect(inside).toBeGreaterThan(outside * 2);
    expect(outside).toBeGreaterThan(0);
  });

  const isBeside = (b: { x: number; y: number; width: number; height: number }, tx: number, ty: number) =>
    tx >= b.x - 1 && tx <= b.x + b.width && ty >= b.y - 1 && ty <= b.y + b.height;

  it('lines some houses up along a sidewalk, with every front door on it', () => {
    let mapsWithRows = 0;
    const directions = new Set<string>();
    for (const { world, layout } of maps) {
      if (layout.rows.length > 0) mapsWithRows++;
      for (const { houses, sidewalk } of layout.rows) {
        expect(houses.length).toBeGreaterThanOrEqual(2);
        const runsAcross = sidewalk.width > sidewalk.height;
        directions.add(runsAcross ? 'across' : 'down');
        for (let ty = sidewalk.y; ty < sidewalk.y + sidewalk.height; ty++) {
          for (let tx = sidewalk.x; tx < sidewalk.x + sidewalk.width; tx++) expect(world.get(tx, ty)).toBe(Tile.Sidewalk);
        }
        for (const { x, y, width, height } of houses) {
          const touches = runsAcross
            ? y + height === sidewalk.y || y === sidewalk.y + sidewalk.height
            : x + width === sidewalk.x || x === sidewalk.x + sidewalk.width;
          expect(touches).toBe(true);
          let doors = 0;
          for (let ty = y; ty < y + height; ty++) {
            for (let tx = x; tx < x + width; tx++) {
              if (world.get(tx, ty) !== Tile.Door) continue;
              doors++;
              expect([[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => world.get(tx + dx, ty + dy) === Tile.Sidewalk)).toBe(true);
            }
          }
          expect(doors).toBe(1);
        }
      }
    }
    expect(mapsWithRows).toBeGreaterThan(maps.length / 2);
    expect(mapsWithRows).toBeLessThan(maps.length);
    expect(directions.size).toBe(2);
  });

  it('puts most lamps by buildings, but not all of them', () => {
    let near = 0;
    let far = 0;
    for (const { world, layout } of maps) {
      for (const { kind, tx, ty } of world.props) {
        if (kind !== 'lamp') continue;
        const isOnRow = layout.rows.some((row) => row.lamps.some((lamp) => lamp.tx === tx && lamp.ty === ty));
        if (isOnRow || layout.buildings.some((b) => isBeside(b, tx, ty))) near++;
        else far++;
      }
    }
    expect(near).toBeGreaterThan(far * 2);
    expect(far).toBeGreaterThan(0);
  });

  it('only puts trash cans beside buildings or lamps, and not beside all of them', () => {
    let cans = 0;
    let buildings = 0;
    let byLampOnly = 0;
    for (const { world, layout } of maps) {
      const props = [...world.props];
      const lamps = props.filter((p) => p.kind === 'lamp');
      buildings += layout.buildings.length;
      for (const { tx, ty } of props.filter((p) => p.kind === 'trashCan')) {
        cans++;
        if (layout.buildings.some((b) => isBeside(b, tx, ty))) continue;
        byLampOnly++;
        expect(lamps.some((l) => Math.abs(l.tx - tx) <= 1 && Math.abs(l.ty - ty) <= 1)).toBe(true);
      }
    }
    expect(byLampOnly).toBeGreaterThan(0);
    expect(cans).toBeGreaterThan(0);
    expect(cans).toBeLessThan(buildings);
  });

  it('includes lakes, some with piers', () => {
    let piers = 0;
    for (const { world, layout } of maps) {
      for (const { x, y, width, height } of layout.lakes) {
        let water = 0;
        for (let ty = y; ty < y + height; ty++) {
          for (let tx = x; tx < x + width; tx++) {
            if (world.get(tx, ty) === Tile.Water) water++;
            if (world.get(tx, ty) === Tile.Pier) piers++;
          }
        }
        expect(water).toBeGreaterThan(10);
      }
    }
    expect(piers).toBeGreaterThan(0);
  });
});

describe('server farms', () => {
  it('are on every map: a fenced yard with one way in, around a steel building full of equipment', () => {
    const sizes = new Set<string>();
    const floorPlans = new Set<number>();
    for (const seed of SEEDS) {
      const { world, layout } = mapFor(seed);
      expect(layout.farms, `seed ${seed}`).toHaveLength(1);
      const [{ building, compound, gate }] = layout.farms;
      expect(world.serverFarms).toEqual([building]);
      sizes.add(`${building.width}x${building.height}`);
      floorPlans.add(world.rooms.filter((room) => contains(building, room.x, room.y)).length);

      let gaps = 0;
      let doors = 0;
      const found = { racks: 0, computers: 0 };
      for (let ty = compound.y; ty < compound.y + compound.height; ty++) {
        for (let tx = compound.x; tx < compound.x + compound.width; tx++) {
          const tile = world.get(tx, ty);
          const kind = world.propAt(tx, ty)?.kind;
          const onFence = tx === compound.x || ty === compound.y || tx === compound.x + compound.width - 1 || ty === compound.y + compound.height - 1;
          if (onFence && !(kind && isFence(kind))) gaps++;
          if (!contains(building, tx, ty)) {
            expect(tile, `seed ${seed}`).toBe(Tile.Sidewalk);
            continue;
          }
          const onWall = tx === building.x || ty === building.y || tx === building.x + building.width - 1 || ty === building.y + building.height - 1;
          if (onWall) expect([Tile.Steel, Tile.SteelWindow, Tile.SteelDoor]).toContain(tile);
          else expect([Tile.Steel, Tile.InnerDoor, Tile.WoodFloor]).toContain(tile);
          expect(world.getHp(tx, ty)).toBe(MAX_HP[tile]);
          if (tile === Tile.SteelDoor) doors++;
          if (kind) expect(kind === 'chair' || isEquipment(kind), `seed ${seed}`).toBe(true);
          if (kind === 'serverRack' || kind === 'mainframe') found.racks++;
          if (kind === 'computer') found.computers++;
        }
      }
      expect([gaps, doors], `seed ${seed}`).toEqual([gate.length, 1]);
      expect(found.racks, `seed ${seed}`).toBeGreaterThanOrEqual(6);
      expect(found.computers, `seed ${seed}`).toBeGreaterThanOrEqual(2);
    }
    expect(sizes.size).toBeGreaterThan(15);
    expect(floorPlans.size).toBe(3); // no side rooms, one or two
  });

  it('have the toughest walls that can be broken', () => {
    for (const tile of Object.values(Tile)) if (tile !== Tile.Steel) expect(MAX_HP[tile]).toBeLessThan(MAX_HP[Tile.Steel]);
    const world = new World(3, 3);
    world.set(1, 1, Tile.Steel);
    for (let i = 1; i < 40 / BLAST.coreDamage; i++) expect(world.damage(1, 1, BLAST.coreDamage)).toBe('damaged');
    expect(world.damage(1, 1, BLAST.coreDamage)).toBe('destroyed');
    expect(world.isSolid(1, 1)).toBe(false);
  });

  it('have fences that stop people but not shots, until they are broken', () => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
    for (const prop of [...sim.world.props]) sim.world.removeProp(prop);
    for (let y = -3; y <= 3; y++) for (let x = -1; x <= 8; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    for (let y = -3; y <= 3; y++) sim.world.addProp('fenceDown', tx + 2, ty + y);
    const [npc] = sim.npcs;
    sim.npcs = [npc];
    Object.assign(npc, { x: player.x + 70, y: player.y, route: [], ticksUntilDecision: 1000 });
    const step = (input: Partial<PlayerInput>, ticks: number) => {
      for (let i = 0; i < ticks; i++) sim.step(new Map([[player.id, { ...idle, ...input }]]));
    };
    step({ fire: true }, 1);
    step({}, 20);
    expect(npc.hp).toBe(NPC_MAX_HP - 1);
    step({ moveX: 1, moveY: 0.3 }, 60);
    expect(player.x).toBeLessThan((tx + 2.5) * TILE_SIZE);
    for (const prop of [...sim.world.props]) sim.world.damageProp(prop, 99);
    step({ moveX: 1 }, 60);
    expect(player.x).toBeGreaterThan((tx + 3) * TILE_SIZE);
  });
});

describe('water', () => {
  it('slows players down, and lets bullets over', () => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const ty = Math.floor(player.y / TILE_SIZE);
    sim.world.set(tx, ty, Tile.Water);
    sim.world.set(tx + 1, ty, Tile.Floor);
    const step = (fire = false) => {
      const { x } = player;
      sim.step(new Map([[player.id, { ...idle, moveX: 1, fire }]]));
      return player.x - x;
    };
    const walked = step(true);
    for (let i = 0; i < 3; i++) step();
    expect(sim.bullets[0].x).toBeGreaterThan((tx + 1) * TILE_SIZE);

    while (!sim.isWading(player.x, player.y)) expect(step()).toBeCloseTo(walked);
    const waded = step();
    expect(waded).toBeGreaterThan(0);
    expect(waded).toBeLessThan(walked * 0.6);
    for (let i = 0; i < 60 && sim.isWading(player.x, player.y); i++) step();
    expect(player.x).toBeGreaterThanOrEqual((tx + 1) * TILE_SIZE); // out the other side
  });
});

describe('props', () => {
  it('stand on open floor unless they hang on walls or grow in water, with every kind present and only some lamps flickering', () => {
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      const props = [...world.props];
      for (const { kind, tx, ty } of props) {
        if (kind === 'sconce') continue; // see below
        if (kind === 'reeds' || kind === 'lilyPad') expect(world.get(tx, ty)).toBe(Tile.Water);
        else if (isFurniture(kind) || isEquipment(kind)) expect(world.get(tx, ty)).toBe(Tile.WoodFloor);
        else expect(isOutdoors(world.get(tx, ty))).toBe(true);
      }
      const lamps = props.filter((p) => p.kind === 'lamp');
      expect(lamps.some((l) => l.flickers), `seed ${seed}`).toBe(true);
      expect(lamps.some((l) => !l.flickers), `seed ${seed}`).toBe(true);
      expect(props.some((p) => p.kind === 'bush'), `seed ${seed}`).toBe(true);
    }
  });

  /** A player with a prop directly to the right, and floor beyond it. */
  function setUp(kind: 'trashCan' | 'lamp' | 'bush') {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const ty = Math.floor(player.y / TILE_SIZE);
    for (let i = 0; i < 4; i++) sim.world.set(tx + i, ty, Tile.Floor);
    sim.world.set(tx + 2, ty, Tile.Dirt);
    const prop = sim.world.addProp(kind, tx, ty);
    return { sim, player, prop, tx, ty };
  }

  it('stop players at their hitbox if solid, but let them through bushes', () => {
    for (const kind of ['trashCan', 'lamp', 'bush'] as const) {
      const { sim, player, tx } = setUp(kind);
      for (let i = 0; i < 20; i++) sim.step(new Map([[player.id, { ...idle, moveX: 1 }]]));
      const centre = (tx + 0.5) * TILE_SIZE;
      if (kind === 'bush') expect(player.x).toBeGreaterThan(centre);
      else expect(player.x).toBeCloseTo(centre - PROP_TYPES[kind].halfWidth - 5);
    }
  });

  it('take one hit per bullet, and only bushes let the bullet carry on', () => {
    for (const kind of ['trashCan', 'lamp', 'bush'] as const) {
      const { sim, player, prop, tx, ty } = setUp(kind);
      const events = sim.step(new Map([[player.id, { ...idle, fire: true }]]));
      for (let i = 0; i < 20; i++) events.push(...sim.step(new Map()));
      expect(prop.hp).toBe(PROP_TYPES[kind].hp - 1);
      expect(events.some((e) => e.type === 'bulletHit')).toBe(kind === 'bush');
      sim.world.damageProp(prop, 99);
      expect(sim.world.propAt(tx, ty)).toBeUndefined();
    }
  });
});

describe('paths', () => {
  it('join the spawn to every clearing, without trees on them or taking over the map', () => {
    for (const seed of SEEDS) {
      const { world, layout, spawn } = mapFor(seed);
      const reached = new Set([`${spawn.tx},${spawn.ty}`]);
      const queue = [[spawn.tx, spawn.ty]];
      for (const [x, y] of queue) {
        expect(['tree', 'deadTree']).not.toContain(world.propAt(x, y)?.kind);
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const tile = world.get(nx, ny);
          if ((tile !== Tile.Path && tile !== Tile.Sidewalk) || reached.has(`${nx},${ny}`)) continue;
          reached.add(`${nx},${ny}`);
          queue.push([nx, ny]);
        }
      }
      for (const { tx, ty } of layout.clearings) expect(reached, `seed ${seed}`).toContain(`${tx},${ty}`);
      for (const { sidewalk } of layout.rows) expect(reached, `seed ${seed}`).toContain(`${sidewalk.x},${sidewalk.y}`);
      // The yards of server farms are paved all over, so they don't count.
      for (const { compound } of layout.farms) for (const tile of reached) if (contains(compound, ...(tile.split(',').map(Number) as [number, number]))) reached.delete(tile);
      expect(reached.size, `seed ${seed}`).toBeGreaterThan(100);
      expect(reached.size, `seed ${seed}`).toBeLessThan(world.width * world.height * 0.15);
    }
  });
});

describe('plants', () => {
  it('grow far more thickly on grass than on bare ground', () => {
    const tiles = { grass: 0, bare: 0 };
    const trees = { grass: 0, bare: 0 };
    const bushes = { grass: 0, bare: 0 };
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      let grass = 0;
      for (let y = 0; y < world.height; y++) {
        for (let x = 0; x < world.width; x++) {
          if (world.get(x, y) === Tile.Grass) grass++;
          if (world.get(x, y) === Tile.Floor) tiles.bare++;
        }
      }
      expect(grass, `seed ${seed}`).toBeGreaterThan(100);
      tiles.grass += grass;
      for (const { kind, tx, ty } of world.props) {
        const ground = world.get(tx, ty) === Tile.Grass ? 'grass' : 'bare';
        if (kind === 'tree') trees[ground]++;
        if (kind === 'bush') bushes[ground]++;
      }
    }
    expect(tiles.bare).toBeGreaterThan(tiles.grass);
    expect(trees.bare).toBeGreaterThan(0);
    expect(trees.grass / tiles.grass).toBeGreaterThan((trees.bare / tiles.bare) * 5);
    expect(bushes.grass / tiles.grass).toBeGreaterThan((bushes.bare / tiles.bare) * 2);
  });
});

describe('furniture', () => {
  it('is in some houses but not all, with every table having a chair facing it', () => {
    const steps = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    const seen = new Set<string>();
    let furnished = 0;
    let empty = 0;
    let twoTables = 0;
    for (const seed of SEEDS) {
      const { world, layout } = mapFor(seed);
      const props = [...world.props];
      for (const { x, y, width, height } of layout.buildings) {
        const inside = props.filter((p) => p.tx > x && p.tx < x + width - 1 && p.ty > y && p.ty < y + height - 1);
        if (inside.length > 0) furnished++;
        else empty++;
        for (const { kind } of inside) seen.add(kind);
        const tables = inside.filter((p) => p.kind === 'table');
        if (tables.length > 1) twoTables++;
        for (const a of tables) {
          for (const b of tables) {
            if (a !== b) expect(Math.hypot(a.tx - b.tx, a.ty - b.ty), `seed ${seed}`).toBeGreaterThanOrEqual(4);
          }
        }
        for (const table of tables) {
          const hasChair = inside.some((p) => {
            const [dx, dy] = steps[p.facing];
            return p.kind === 'chair' && p.tx + dx === table.tx && p.ty + dy === table.ty;
          });
          expect(hasChair, `seed ${seed}`).toBe(true);
        }
      }
    }
    expect([...seen].sort()).toEqual([
      'bath', 'bathFoot', 'bed', 'bedFoot', 'chair', 'floorLamp', 'fridge', 'radio', 'table', 'toilet', 'tv', 'wardrobe',
    ]);
    expect(furnished).toBeGreaterThan(empty);
    expect(twoTables).toBeGreaterThan(0);
    expect(empty).toBeGreaterThan(0);
  });

  it('includes wardrobes and closed fridges, with a wall behind and space in front', () => {
    for (const seed of SEEDS) {
      const { world, layout } = mapFor(seed);
      const tall = [...world.props].filter((p) => p.kind === 'wardrobe' || p.kind === 'fridge');
      for (const { kind, tx, ty, on } of tall) {
        expect([Tile.Brick, Tile.WoodWall], `seed ${seed}`).toContain(world.get(tx, ty - 1));
        expect(passable(world, tx, ty + 1), `seed ${seed}`).toBe(true);
        if (kind !== 'fridge') continue;
        expect(on).toBe(false);
        // So that its door can open. A sconce would be on the far side of a wall.
        expect([undefined, 'sconce'], `seed ${seed}`).toContain(world.propAt(tx + 1, ty)?.kind);
      }
      for (const house of layout.buildings) {
        const fridges = tall.filter((p) => p.kind === 'fridge' && contains(house, p.tx, p.ty));
        expect(fridges.length, `seed ${seed}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('includes whole beds, which can be got at from at least one side', () => {
    let beds = 0;
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      for (const { kind, tx, ty } of world.props) {
        if (kind === 'bedFoot') expect(world.propAt(tx, ty - 1)?.kind).toBe('bed');
        if (kind !== 'bed') continue;
        beds++;
        expect(world.propAt(tx, ty + 1)?.kind).toBe('bedFoot');
        expect([Tile.Brick, Tile.WoodWall]).toContain(world.get(tx, ty - 1));
        const around = [[-1, 0], [1, 0], [-1, 1], [1, 1], [0, 2]];
        expect(around.some(([dx, dy]) => passable(world, tx + dx, ty + dy)), `seed ${seed}`).toBe(true);
      }
    }
    expect(beds).toBeGreaterThan(SEEDS.length);
  });

  it('keeps clear of the inside of front doors', () => {
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      for (const { kind, tx, ty } of world.props) {
        if (!isFurniture(kind)) continue;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) expect(world.get(tx + dx, ty + dy), `seed ${seed}`).not.toBe(Tile.Door);
        }
      }
    }
  });

  it('lets players open and close fridges, but not wardrobes', () => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE) + 1, Math.floor(player.y / TILE_SIZE)];
    const use = () => sim.step(new Map([[player.id, { ...idle, interact: true }]]));
    const fridge = sim.world.addProp('fridge', tx, ty);
    expect(use()).toEqual([{ type: 'propToggled', id: fridge.id }]);
    expect(fridge.on).toBe(true);
    use();
    expect(fridge.on).toBe(false);
    sim.world.removeProp(fridge);
    sim.world.addProp('wardrobe', tx, ty);
    expect(sim.interactableInReach(player)).toBeNull();
  });
});

describe('sitting', () => {
  /** A player in an open room, with a chair on the tile to their right. */
  function setUp() {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE);
    const ty = Math.floor(player.y / TILE_SIZE);
    for (const prop of [...sim.world.props]) sim.world.removeProp(prop);
    sim.npcs = [];
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 6; x++) sim.world.set(tx + x, ty + y, Tile.WoodFloor);
    const chair = sim.world.addProp('chair', tx + 1, ty, { facing: 'down' });
    const step = (input: Partial<PlayerInput> = {}) => sim.step(new Map([[player.id, { ...idle, ...input }]]));
    const centre = { x: (tx + 1.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE };
    return { sim, player, chair, step, centre, tx, ty };
  }

  it('puts them in the chair, and E puts them back where they were', () => {
    const { player, step, centre } = setUp();
    const { x, y } = player;
    step({ interact: true });
    expect(player).toMatchObject(centre);
    step();
    expect(player).toMatchObject(centre);
    step({ interact: true });
    expect(player).toMatchObject({ x, y, seat: null });
  });

  it('ends on moving, but only once the keys they walked up with are released', () => {
    const { player, step, centre } = setUp();
    step({ interact: true, moveX: 1 });
    for (let i = 0; i < 10; i++) step({ moveX: 1 });
    expect(player).toMatchObject(centre);
    step();
    for (let i = 0; i < 10; i++) step({ moveX: 1 });
    expect(player.seat).toBeNull();
    expect(player.x).toBeGreaterThan(centre.x + 11);
  });

  it('can be left on any side, whichever way it was entered', () => {
    for (const [moveX, moveY] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
      const { player, step, centre } = setUp();
      step({ interact: true });
      step();
      step({ moveX, moveY });
      expect(player.seat).toBeNull();
      expect([Math.sign(player.x - centre.x), Math.sign(player.y - centre.y)]).toEqual([moveX, moveY]);
    }
  });

  it('never leaves them inside a wall', () => {
    const { sim, player, step, tx, ty } = setUp();
    step({ interact: true });
    step();
    // Everything but the tile below the chair is blocked, including where they came from.
    for (const [dx, dy] of [[0, 0], [0, -1], [1, -1], [2, -1], [2, 0], [0, 1], [2, 1]]) {
      sim.world.set(tx + dx, ty + dy, Tile.Bedrock);
    }
    step({ moveX: 1 });
    expect([Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)]).toEqual([tx + 1, ty + 1]);
  });

  it('is for one person per chair, and ends if the chair breaks', () => {
    const { sim, player, chair, step } = setUp();
    const friend = withGun(sim.addPlayer());
    step({ interact: true });
    expect(sim.interactableInReach(friend)).toBeNull();
    sim.world.damageProp(chair, 99);
    step();
    expect(player.seat).toBeNull();
    const { x } = player;
    step({ moveX: 1 });
    expect(player.x).toBeGreaterThan(x);
  });

  it('lets them shoot and throw in any direction without hitting their own chair', () => {
    for (let i = 0; i < 16; i++) {
      const aim = (i / 16) * Math.PI * 2;
      const { sim, player, chair, step } = setUp();
      step({ interact: true });
      step({ fire: true, aim });
      for (let t = 0; t < 10; t++) step();
      expect(chair.hp).toBe(PROP_TYPES.chair.hp);
      player.weapon = 'fishGrenade';
      step({ fire: true, aim });
      for (let t = 0; t < 10; t++) step();
      const [fish] = sim.grenades;
      expect(Math.hypot(fish.x - player.x, fish.y - player.y)).toBeGreaterThan(20);
    }
  });
});

describe('lamps', () => {
  it('start on at night and off by day, with even odds of each', () => {
    const nights = SEEDS.filter(isNight).length;
    expect(nights).toBeGreaterThan(35);
    expect(nights).toBeLessThan(65);
    for (const seed of SEEDS) {
      for (const { kind, on } of mapFor(seed).world.props) if (isLamp(kind)) expect(on).toBe(isNight(seed));
    }
  });

  it.each(['lamp', 'floorLamp'] as const)('can be switched off and on by someone beside them (%s)', (kind) => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const lamp = sim.world.addProp(kind, tx, Math.floor(player.y / TILE_SIZE));
    const use = () => sim.step(new Map([[player.id, { ...idle, interact: true }]]));
    expect(use()).toEqual([{ type: 'propToggled', id: lamp.id }]);
    expect(lamp.on).toBe(false);
    use();
    expect(lamp.on).toBe(true);
  });
});

describe('sconces', () => {
  it('hang on the outside walls of some houses, with open ground in front', () => {
    let lit = 0;
    let unlit = 0;
    for (const seed of SEEDS) {
      const { world, layout } = mapFor(seed);
      const sconces = [...world.props].filter((p) => p.kind === 'sconce');
      for (const sconce of sconces) {
        expect([Tile.Brick, Tile.WoodWall], `seed ${seed}`).toContain(world.get(sconce.tx, sconce.ty));
        const front = groundTile(sconce);
        expect(isOutdoors(world.get(front.tx, front.ty)), `seed ${seed}`).toBe(true);
        expect(world.propAt(front.tx, front.ty), `seed ${seed}`).toBeUndefined();
      }
      for (const house of layout.buildings) {
        if (sconces.some((p) => contains(house, p.tx, p.ty))) lit++;
        else unlit++;
      }
    }
    expect(lit).toBeGreaterThan(unlit / 5);
    expect(unlit).toBeGreaterThan(lit);
  });

  /** A player with a wall directly to the right, and a sconce on one side of it. */
  function setUp(facing: 'left' | 'right') {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const ty = Math.floor(player.y / TILE_SIZE);
    sim.world.set(tx, ty, Tile.Brick);
    const sconce = sim.world.addProp('sconce', tx, ty, { facing });
    const act = (input: Partial<PlayerInput>, ticks = 1) => {
      for (let i = 0; i < ticks; i++) sim.step(new Map([[player.id, { ...idle, ...input }]]));
    };
    return { sim, sconce, tx, ty, act };
  }

  it('can be shot out from in front, but not through the wall, and never switched', () => {
    const near = setUp('left');
    near.act({ interact: true });
    expect(near.sconce.on).toBe(true);
    near.act({ fire: true });
    near.act({}, 10);
    expect(near.sim.world.propAt(near.tx, near.ty)).toBeUndefined();
    expect(near.sim.world.getHp(near.tx, near.ty)).toBe(MAX_HP[Tile.Brick]);

    const far = setUp('right');
    far.act({ interact: true });
    expect(far.sconce.on).toBe(true);
    far.act({ fire: true });
    far.act({}, 10);
    expect(far.sim.world.propAt(far.tx, far.ty)).toBe(far.sconce);
    expect(far.sim.world.getHp(far.tx, far.ty)).toBeLessThan(MAX_HP[Tile.Brick]);
  });

  it('fall when their wall is destroyed', () => {
    const { sim, tx, ty, act } = setUp('right');
    sim.world.damage(tx, ty, MAX_HP[Tile.Brick] - 1);
    act({ fire: true });
    act({}, 10);
    expect(sim.world.isSolid(tx, ty)).toBe(false);
    expect(sim.world.propAt(tx, ty)).toBeUndefined();
  });
});

describe('fists', () => {
  /** A player with a clear floor around them, and something one tile to the right. */
  function setUp() {
    const sim = new Simulation(1);
    const player = sim.addPlayer();
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
    for (const prop of [...sim.world.props]) sim.world.damageProp(prop, 999);
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 9; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    const [npc, witness] = sim.npcs;
    sim.npcs = [];
    /** Holds fire down, and returns how many punches were thrown and how many landed. */
    const punch = (ticks = 1, aim = 0) => {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) events.push(...sim.step(new Map([[player.id, { ...idle, fire: true, aim }]])));
      const thrown = events.filter((e) => e.type === 'punched');
      return { thrown: thrown.length, landed: thrown.filter((e) => e.landed).length, events };
    };
    return { sim, world: sim.world, player, npc, witness, tx, ty, punch };
  }

  it('are what players start with, and hit nothing out of reach', () => {
    const { sim, player, npc, punch } = setUp();
    expect(player.weapon).toBe('fists');
    sim.npcs = [npc];
    Object.assign(npc, { x: player.x + 30, y: player.y });
    const { thrown, landed } = punch();
    expect([thrown, landed, npc.hp, sim.bullets.length]).toEqual([1, 0, 5, 0]);
  });

  it('hurt villagers and knock them back, no faster than one punch at a time', () => {
    const { sim, player, npc, punch } = setUp();
    sim.npcs = [npc];
    Object.assign(npc, { x: player.x + 12, y: player.y });
    expect(punch().landed).toBe(1);
    expect(npc.hp).toBe(4);
    expect(npc.x).toBeGreaterThan(player.x + 15);
    expect(npc.fears.map(({ playerId }) => playerId)).toEqual([player.id]);
    expect(punch(WEAPONS.fists.cooldownTicks - 1).thrown).toBe(0);
    expect(punch(2).thrown).toBe(1);
  });

  it('alarm only those who see someone hurt, as they make no noise', () => {
    for (const hasVictim of [true, false]) {
      const { sim, player, npc, witness, punch } = setUp();
      sim.npcs = hasVictim ? [npc, witness] : [witness];
      Object.assign(npc, { x: player.x + 12, y: player.y });
      Object.assign(witness, { x: player.x + 60, y: player.y + 20 });
      punch();
      expect(witness.fearTicks > 0).toBe(hasVictim);
    }
  });

  it('break glass and props, but not walls', () => {
    const { world, tx, ty, punch } = setUp();
    world.set(tx + 1, ty, Tile.Window);
    punch();
    expect(world.isSolid(tx + 1, ty)).toBe(false);
    world.addProp('trashCan', tx + 1, ty);
    punch(300);
    expect(world.propAt(tx + 1, ty)).toBeUndefined();
    world.set(tx + 1, ty, Tile.Dirt);
    const hp = world.getHp(tx + 1, ty);
    expect(punch(100).landed).toBeGreaterThan(3);
    expect(world.getHp(tx + 1, ty)).toBe(hp);
  });

  it('do not hit the chair they are sitting on', () => {
    const { world, player, tx, ty, punch, sim } = setUp();
    const chair = world.addProp('chair', tx + 1, ty);
    sim.step(new Map([[player.id, { ...idle, interact: true }]]));
    expect(player.seat?.propId).toBe(chair.id);
    for (let i = 0; i < 16; i++) expect(punch(20, (i / 16) * Math.PI * 2).landed).toBe(0);
  });
});

describe('rocket launcher', () => {
  /** A player with a rocket launcher, in a solid block of one material but for the row they're in. */
  function setUp(material: Tile) {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE);
    const ty = Math.floor(player.y / TILE_SIZE);
    for (const prop of [...sim.world.props]) sim.world.damageProp(prop, 999);
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 9; x++) sim.world.set(tx + x, ty + y, material);
    for (let x = 0; x < 5; x++) sim.world.set(tx + x, ty, Tile.Floor);
    sim.step(new Map([[player.id, { ...idle, switchWeapon: true }]]));
    const shoot = () => {
      const events = sim.step(new Map([[player.id, { ...idle, fire: true }]]));
      for (let i = 0; i < 40; i++) events.push(...sim.step(new Map()));
      return events;
    };
    return { sim, player, tx, ty, shoot };
  }

  it('is reached by switching weapons, which cycles back round', () => {
    const { sim, player } = setUp(Tile.Dirt);
    expect(player.weapon).toBe('rocketLauncher');
    for (let i = 1; i < WEAPON_ORDER.length; i++) sim.step(new Map([[player.id, { ...idle, switchWeapon: true }]]));
    expect(player.weapon).toBe('gun');
  });

  it('blows a crater in one shot, rather than hitting a single tile', () => {
    const { sim, tx, ty, shoot } = setUp(Tile.Stone);
    const events = shoot();
    expect(events.filter((e) => e.type === 'explosion')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'tileDestroyed').length).toBeGreaterThanOrEqual(3);
    expect(sim.world.isSolid(tx + 5, ty)).toBe(false);
    expect(sim.world.isSolid(tx + 9, ty)).toBe(true);
    expect(sim.bullets).toHaveLength(0);
  });

  it("doesn't break bedrock", () => {
    const { sim, tx, ty, shoot } = setUp(Tile.Bedrock);
    expect(shoot().some((e) => e.type === 'tileDestroyed')).toBe(false);
    expect(sim.world.get(tx + 5, ty)).toBe(Tile.Bedrock);
  });

  it('destroys nearby props', () => {
    const { sim, tx, ty, shoot } = setUp(Tile.Bedrock);
    sim.world.addProp('trashCan', tx + 4, ty);
    shoot();
    expect(sim.world.propAt(tx + 4, ty)).toBeUndefined();
  });
});

describe('beds', () => {
  /** A player in an open room, with a bed to their right. Its foot is on their row, or else its head. */
  function setUp(atFoot: boolean) {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const [tx, row] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
    const ty = atFoot ? row - 1 : row;
    for (const prop of [...sim.world.props]) sim.world.removeProp(prop);
    sim.npcs = [];
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 6; x++) sim.world.set(tx + x, row + y, Tile.WoodFloor);
    const bed = sim.world.addProp('bed', tx + 1, ty);
    sim.world.addProp('bedFoot', tx + 1, ty + 1);
    const step = (input: Partial<PlayerInput> = {}) => sim.step(new Map([[player.id, { ...idle, ...input }]]));
    return { sim, player, bed, step, tx, ty };
  }

  it('can be got into from either end, and out of again', () => {
    for (const atFoot of [false, true]) {
      const { sim, player, step, tx, ty } = setUp(atFoot);
      const { x, y } = player;
      step({ interact: true });
      expect(sim.isLyingDown(player)).toBe(true);
      expect(player).toMatchObject({ x: (tx + 1.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE });
      step({ fire: true });
      expect(sim.bullets).toHaveLength(0); // asleep
      step({ interact: true });
      expect(player).toMatchObject({ x, y, seat: null });
    }
  });

  it('can be got out of on any side, whichever way they were entered', () => {
    for (const kind of ['bed', 'bath'] as const) {
      for (const [moveX, moveY] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
        const { sim, player, bed, step, tx, ty } = setUp(false);
        sim.world.removeProp(bed);
        sim.world.removeProp(sim.world.propAt(tx + 1, ty + 1)!);
        sim.world.addProp(kind, tx + 1, ty);
        sim.world.addProp(`${kind}Foot`, tx + 1, ty + 1);
        step({ interact: true });
        step();
        step({ moveX, moveY });
        expect(player.seat).toBeNull();
        // They were entered from the left.
        const tile = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
        expect(tile).toEqual([tx + 1 + moveX, moveY > 0 ? ty + 2 : ty + moveY]);
      }
    }
  });

  it('are left as near as possible to the way they push, if that way is blocked', () => {
    const { sim, player, step, tx, ty } = setUp(false);
    for (let y = -1; y <= 2; y++) sim.world.set(tx + 2, ty + y, Tile.Brick);
    step({ interact: true });
    step();
    step({ moveX: 1, moveY: 1 });
    expect([Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)]).toEqual([tx + 1, ty + 2]);
  });

  it('break as one, whichever end is hit', () => {
    for (const atFoot of [false, true]) {
      const { sim, player, step } = setUp(atFoot);
      const events: SimEvent[] = [];
      for (let i = 0; i < 60; i++) events.push(...step({ fire: true }));
      expect([...sim.world.props]).toHaveLength(0);
      expect(events.flatMap((e) => (e.type === 'propDestroyed' ? [e.kind] : [])).sort()).toEqual(['bed', 'bedFoot']);
      expect(player.seat).toBeNull();
    }
  });
});

describe('bathrooms', () => {
  it('have only a toilet and a bath, each with its back to a wall, and are always side rooms', () => {
    let baths = 0;
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      const props = [...world.props];
      for (const { kind, tx, ty } of props) {
        if (kind === 'bathFoot') expect(world.propAt(tx, ty - 1)?.kind).toBe('bath');
        if (kind !== 'bath' && kind !== 'toilet') continue;
        const room = world.roomAt(tx, ty)!;
        expect(room, `seed ${seed}`).toBeDefined();
        const others = props.filter((p) => isFurniture(p.kind) && contains(room, p.tx, p.ty)).map((p) => p.kind);
        for (const other of others) expect(['bath', 'bathFoot', 'toilet'], `seed ${seed}`).toContain(other);
        expect(world.isSolid(tx, ty - 1)).toBe(true);
        if (kind === 'toilet') expect(passable(world, tx, ty + 1), `seed ${seed}`).toBe(true);
        if (kind !== 'bath') continue;
        baths++;
        expect(world.propAt(tx, ty + 1)?.kind).toBe('bathFoot');
        expect([-1, 1].some((dx) => passable(world, tx + dx, ty + 1)), `seed ${seed}`).toBe(true);
      }
    }
    expect(baths).toBeGreaterThan(SEEDS.length / 2);
  });

  it('can be used: toilets are for sitting on, and baths for lying in', () => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE) + 1, Math.floor(player.y / TILE_SIZE)];
    const step = (input: Partial<PlayerInput> = {}) => sim.step(new Map([[player.id, { ...idle, ...input }]]));
    const toilet = sim.world.addProp('toilet', tx, ty);
    step({ interact: true });
    expect(player.seat?.propId).toBe(toilet.id);
    expect(sim.isLyingDown(player)).toBe(false);
    step({ interact: true });
    sim.world.removeProp(toilet);
    sim.world.addProp('bath', tx, ty);
    sim.world.addProp('bathFoot', tx, ty + 1);
    step({ interact: true });
    expect(sim.isLyingDown(player)).toBe(true);
    step({ interact: true });
    const events: SimEvent[] = [];
    for (let i = 0; i < 80; i++) events.push(...step({ fire: true }));
    expect(events.flatMap((e) => (e.type === 'propDestroyed' ? [e.kind] : [])).sort()).toEqual(['bath', 'bathFoot']);
  });
});

describe('TVs, radios and rugs', () => {
  it('start switched off, and E switches them', () => {
    for (const kind of ['tv', 'radio'] as const) {
      const sim = new Simulation(1);
      const player = withGun(sim.addPlayer());
      const prop = sim.world.addProp(kind, Math.floor(player.x / TILE_SIZE) + 1, Math.floor(player.y / TILE_SIZE));
      expect(prop.on).toBe(false);
      const events = sim.step(new Map([[player.id, { ...idle, interact: true }]]));
      expect(events).toEqual([{ type: 'propToggled', id: prop.id }]);
      expect(prop.on).toBe(true);
    }
  });

  it('can be told apart from a chair just as close, by aiming', () => {
    for (const [aim, type] of [[-Math.PI / 2, 'switch'], [Math.PI / 2, 'seat']] as const) {
      const sim = new Simulation(1);
      const player = withGun(sim.addPlayer());
      const [tx, ty] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
      sim.world.addProp('tv', tx, ty - 1);
      sim.world.addProp('chair', tx, ty + 1, { facing: 'up' });
      player.aim = aim;
      expect(sim.interactableInReach(player)?.type).toBe(type);
    }
  });

  it('has rugs that each lie flat within one room', () => {
    let rugs = 0;
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      for (const { x, y, width, height } of world.rugs) {
        rugs++;
        for (let ty = y; ty < y + height; ty++) {
          for (let tx = x; tx < x + width; tx++) {
            expect(world.get(tx, ty), `seed ${seed}`).toBe(Tile.WoodFloor);
            expect(world.roomAt(tx, ty)).toBe(world.roomAt(x, y));
          }
        }
      }
    }
    expect(rugs).toBeGreaterThan(SEEDS.length);
  });
});

describe('health', () => {
  /** A player in the open, with nobody and nothing else around. */
  function setUp() {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    for (const prop of [...sim.world.props]) sim.world.removeProp(prop);
    sim.npcs = [];
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
    for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    const step = (input: Partial<PlayerInput> = {}, ticks = 1) =>
      Array.from({ length: ticks }, () => sim.step(new Map([[player.id, { ...idle, ...input }]]))).flat();
    /** Sets off an explosion this many pixels to their right. */
    const blast = (distance: number) => {
      const shot = { id: -1, ownerId: 0, weapon: 'rocketLauncher', vx: 0, vy: 0, life: 1, lastPropId: 0 } as const;
      sim.bullets.push({ ...shot, x: player.x + distance, y: player.y });
      return step();
    };
    return { sim, player, step, blast, tx, ty };
  }

  it('is lost to explosions, more so close up', () => {
    const { player, blast } = setUp();
    expect(player.hp).toBe(PLAYER_MAX_HP);
    blast(BLAST.radius + 5);
    expect(player.hp).toBe(PLAYER_MAX_HP);
    expect(blast(BLAST.radius - 5)).toContainEqual({ type: 'playerHurt', id: player.id, x: player.x, y: player.y });
    expect(player.hp).toBe(PLAYER_MAX_HP - BLAST.damage);
    blast(5);
    expect(player.hp).toBe(PLAYER_MAX_HP - BLAST.damage - BLAST.coreDamage);
  });

  it('is lost a little at a time to gas, and comes back after a while out of trouble', () => {
    const { sim, player, step } = setUp();
    sim.gasClouds.push({ id: -1, ownerId: null, x: player.x, y: player.y, ticksLeft: 120 });
    step({}, 120);
    expect(player.hp).toBeLessThan(PLAYER_MAX_HP);
    expect(player.hp).toBeGreaterThan(PLAYER_MAX_HP / 2);
    step({}, 2500);
    expect(player.hp).toBe(PLAYER_MAX_HP);
  });

  it('running out makes them faint, and ends the level a little later', () => {
    const { sim, player, step, blast } = setUp();
    blast(5);
    const events = blast(5);
    expect(events.map((e) => e.type)).toContain('playerFainted');
    const { x, y } = player;
    // They can't do anything, and nothing more can happen to them.
    for (let i = 0; i < FAINT_TICKS - 5; i++) step({ moveX: 1, fire: true, interact: true });
    expect(blast(5).map((e) => e.type)).not.toContain('playerFainted');
    expect(player).toMatchObject({ x, y, hp: 0 });
    expect(sim.bullets).toHaveLength(0);
    expect(sim.isOver).toBe(false);
    step({}, 5);
    expect(sim.isOver).toBe(true);
  });

  it('comes back at the spawn while a friend is still standing', () => {
    const { sim, player, step, blast } = setUp();
    const spawn = { x: player.x, y: player.y };
    step({ moveX: 1 }, 60);
    const friend = withGun(sim.addPlayer({ x: player.x - 6 * TILE_SIZE, y: player.y }));
    blast(5);
    blast(5);
    expect(player.faintTicks).toBeGreaterThan(0);
    step({}, FAINT_TICKS);
    expect(player).toMatchObject({ ...spawn, hp: PLAYER_MAX_HP, faintTicks: 0 });
    expect(friend.hp).toBe(PLAYER_MAX_HP);
    expect(sim.isOver).toBe(false);
  });

  it('gets them out of their chair on fainting', () => {
    const { sim, player, step, blast, tx, ty } = setUp();
    sim.world.addProp('bed', tx + 1, ty);
    sim.world.addProp('bedFoot', tx + 1, ty + 1);
    step({ interact: true });
    expect(player.seat).not.toBeNull();
    player.hp = 1;
    blast(30);
    expect(player.faintTicks).toBeGreaterThan(0);
    expect(player.seat).toBeNull();
  });
});

describe('chainsaw', () => {
  /** A player holding one in the open, facing right. */
  function setUp() {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    player.weapon = 'chainsaw';
    for (const prop of [...sim.world.props]) sim.world.removeProp(prop);
    const villager = sim.npcs[0];
    sim.npcs = [];
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 16; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    const step = (fire: boolean, ticks = 1) =>
      Array.from({ length: ticks }, () => sim.step(new Map([[player.id, { ...idle, fire }]]))).flat();
    const addVillager = (distance: number) => {
      sim.npcs = [Object.assign(villager, { x: player.x + distance, y: player.y })];
      return villager;
    };
    return { sim, player, step, addVillager, tx, ty };
  }

  it('cuts people within reach while fire is held, and only then', () => {
    const { sim, player, step, addVillager } = setUp();
    const villager = addVillager(16);
    step(false, 5);
    expect(player.sawing).toBe(false);
    villager.x = player.x + 16;
    const { hp } = villager;
    const events = step(true);
    expect(player.sawing).toBe(true);
    expect(villager.hp).toBe(hp - CHAINSAW.damage);
    expect(events).toContainEqual(expect.objectContaining({ type: 'sawed', playerId: player.id, killed: false }));
    addVillager(60);
    villager.hp = hp;
    step(true, 3);
    expect(villager.hp).toBe(hp);
    expect(sim.thrownSaws).toHaveLength(0);
  });

  it('cuts through walls, but not to what is behind them', () => {
    const { sim, step, addVillager, tx, ty } = setUp();
    sim.world.set(tx + 1, ty, Tile.WoodWall);
    const villager = addVillager(20);
    const { hp } = villager;
    step(true);
    expect(villager.hp).toBe(hp);
    sim.npcs = [];
    step(true, MAX_HP[Tile.WoodWall] * CHAINSAW.cutTicks);
    expect(sim.world.isSolid(tx + 1, ty)).toBe(false);
  });

  it('is thrown by a double tap, but not by two slow ones or letting go after a long cut', () => {
    const { sim, player, step } = setUp();
    step(true, 40);
    step(false, 3);
    step(true, 2);
    expect(sim.thrownSaws).toHaveLength(0);
    step(false, CHAINSAW.doubleTapTicks);
    step(true, 2);
    expect(sim.thrownSaws).toHaveLength(0);
    step(false, 4);
    step(true);
    expect(sim.thrownSaws).toHaveLength(1);
    // Nothing to cut with until there's another.
    step(true, 5);
    expect(player.sawing).toBe(false);
    step(true, WEAPONS.chainsaw.cooldownTicks);
    expect(player.sawing).toBe(true);
    expect(sim.thrownSaws).toHaveLength(1);
  });

  it('flies through people, smashes what it can, then comes to rest and goes', () => {
    const { sim, step, addVillager, tx, ty } = setUp();
    const crate = sim.world.addProp('crate', tx + 7, ty);
    sim.world.set(tx + 9, ty, Tile.Brick);
    step(true);
    step(false);
    addVillager(50);
    const events = step(true);
    const [saw] = sim.thrownSaws;
    events.push(...step(false, 120));
    expect(events).toContainEqual(expect.objectContaining({ type: 'sawed', killed: true, playerId: null }));
    expect(saw.isBloody).toBe(true);
    expect(crate.hp).toBeLessThanOrEqual(0);
    expect(sim.world.getHp(tx + 9, ty)).toBeLessThan(MAX_HP[Tile.Brick]);
    expect(isResting(saw)).toBe(true);
    step(false, WEAPONS.chainsaw.lifeTicks);
    expect(sim.thrownSaws).toHaveLength(0);
  });
});

describe('benches', () => {
  it('stand whole on grass among trees, with open ground in front, on most maps', () => {
    let maps = 0;
    const facings = new Set<string>();
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      const props = [...world.props];
      const halves = props.filter((p) => isBench(p.kind));
      if (halves.length > 0) maps++;
      for (const half of halves) {
        const { kind, tx, ty, facing } = half;
        facings.add(facing);
        expect(kind === 'benchTop' || kind === 'benchBottom').toBe(facing === 'left' || facing === 'right');
        const other = otherHalf(half)!;
        expect(world.propAt(other.tx, other.ty)).toMatchObject({ kind: other.kind, facing });
        expect(world.get(tx, ty)).toBe(Tile.Grass);
        const { dx, dy } = facingStep(facing);
        expect(passable(world, tx + dx, ty + dy), `seed ${seed}`).toBe(true);
        expect(props.some((p) => p.kind === 'tree' && Math.hypot(p.tx - tx, p.ty - ty) <= 6)).toBe(true);
      }
    }
    expect(maps).toBeGreaterThan(SEEDS.length * 0.7);
    expect(facings.size).toBe(4);
  });

  /** A player in the open, with a bench to their right. */
  function setUp(sideways = false) {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    for (const prop of [...sim.world.props]) sim.world.removeProp(prop);
    sim.npcs = [];
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE) + 1, Math.floor(player.y / TILE_SIZE)];
    for (let y = -6; y <= 6; y++) for (let x = -7; x <= 7; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    const left = sideways
      ? sim.world.addProp('benchTop', tx, ty, { facing: 'left' })
      : sim.world.addProp('benchLeft', tx, ty, { facing: 'down' });
    const right = sideways
      ? sim.world.addProp('benchBottom', tx, ty + 1, { facing: 'left' })
      : sim.world.addProp('benchRight', tx + 1, ty, { facing: 'down' });
    const step = (input: Partial<PlayerInput> = {}) => sim.step(new Map([[player.id, { ...idle, ...input }]]));
    return { sim, player, left, right, step, tx, ty };
  }

  it('seat two people side by side', () => {
    const { sim, player, left, right, step, tx, ty } = setUp();
    const friend = withGun(sim.addPlayer({ x: (tx + 2.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE }));
    step({ interact: true });
    sim.step(new Map([[friend.id, { ...idle, interact: true }]]));
    expect([player.seat?.propId, friend.seat?.propId]).toEqual([left.id, right.id]);
  });

  it('seat two people on one that faces sideways too, who can get up on either side', () => {
    for (const moveX of [-1, 1]) {
      const { sim, player, left, right, step, tx, ty } = setUp(true);
      const friend = withGun(sim.addPlayer({ x: (tx + 1.5) * TILE_SIZE, y: (ty + 1.5) * TILE_SIZE }));
      step({ interact: true });
      sim.step(new Map([[friend.id, { ...idle, interact: true }]]));
      expect([player.seat?.propId, friend.seat?.propId]).toEqual([left.id, right.id]);
      step();
      step({ moveX });
      expect(player.seat).toBeNull();
      expect([Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)]).toEqual([tx + moveX, ty]);
    }
  });

  it.each([false, true])('break as one, but not from being shot or thrown from (sideways: %s)', (sideways) => {
    for (let i = 0; i < 24; i++) {
      for (const weapon of ['gun', 'rocketLauncher', 'fishGrenade'] as const) {
        const { sim, player, left, right, step } = setUp(sideways);
        step({ interact: true });
        player.weapon = weapon;
        step({ fire: true, aim: (i / 24) * Math.PI * 2 });
        for (let t = 0; t < 12; t++) step();
        expect([left.hp, right.hp]).toEqual([3, 3]);
        const [shot] = weapon === 'fishGrenade' ? sim.grenades : sim.bullets;
        expect(Math.hypot(shot.x - player.x, shot.y - player.y)).toBeGreaterThan(20);
      }
    }
    const { sim, left, step } = setUp(sideways);
    for (let t = 0; t < 60 && left.hp > 0; t++) step({ fire: true });
    expect([...sim.world.props]).toHaveLength(0);
  });
});

describe('outhouses', () => {
  it('open and close, and let out gas when destroyed', () => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE) + 1, Math.floor(player.y / TILE_SIZE)];
    const outhouse = sim.world.addProp('outhouse', tx, ty);
    const step = (input: Partial<PlayerInput>) => sim.step(new Map([[player.id, { ...idle, ...input }]]));
    expect(outhouse.on).toBe(false);
    step({ interact: true });
    expect(outhouse.on).toBe(true);
    for (let i = 0; i < 60; i++) step({ fire: true });
    expect(sim.world.propAt(tx, ty)).toBeUndefined();
    expect(sim.gasClouds).toHaveLength(1);
  });
});

describe('wild things', () => {
  it('are all found on most maps, and outhouses on some', () => {
    const maps = new Map<string, number>();
    for (const seed of SEEDS) {
      for (const kind of new Set([...mapFor(seed).world.props].map((p) => p.kind))) maps.set(kind, (maps.get(kind) ?? 0) + 1);
    }
    for (const kind of ['boulder', 'stump', 'log', 'mushroom', 'reeds', 'lilyPad']) {
      expect(maps.get(kind), kind).toBeGreaterThan(SEEDS.length * 0.8);
    }
    expect(maps.get('outhouse')).toBeGreaterThan(SEEDS.length * 0.5);
  });
});

describe('barrels', () => {
  /** A player in a bedrock corridor, with barrels at these distances to the right, in tiles. */
  function setUp(...distances: number[]) {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
    for (const prop of [...sim.world.props]) sim.world.removeProp(prop);
    sim.npcs = [];
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 16; x++) sim.world.set(tx + x, ty + y, Tile.Bedrock);
    for (let x = 0; x < 14; x++) sim.world.set(tx + x, ty, Tile.Floor);
    for (const distance of distances) sim.world.addProp('barrel', tx + distance, ty);
    /** Decides whether the next barrel to be shot is pierced. */
    const setPierced = (pierced: boolean) => Object.assign(sim, { rng: () => (pierced ? 0.1 : 0.9) });
    setPierced(false);
    /** The ticks on which each explosion happened. */
    const shootUntilQuiet = (shots = 3) => {
      const ticks: number[] = [];
      for (let i = 0; i < 300; i++) {
        const fire = i < shots * WEAPONS.gun.cooldownTicks;
        for (const event of sim.step(new Map([[player.id, { ...idle, fire }]]))) if (event.type === 'explosion') ticks.push(i);
      }
      return ticks;
    };
    return { sim, player, tx, ty, setPierced, shootUntilQuiet };
  }

  it('catch fire after one shot and explode later, or sooner if shot again', () => {
    const [one, three] = [setUp(5), setUp(5)];
    const [barrel] = one.sim.world.props;
    expect(barrel.on).toBe(false);
    const slow = one.shootUntilQuiet(1);
    expect(barrel.on).toBe(true);
    const fast = three.shootUntilQuiet(3);
    expect(slow).toHaveLength(1);
    expect(fast).toHaveLength(1);
    expect(slow[0]).toBeGreaterThanOrEqual(BARREL_BURN_TICKS);
    expect(fast[0]).toBeLessThan(40);
    expect([...one.sim.world.props]).toHaveLength(0);
    expect([...three.sim.world.props]).toHaveLength(0);
  });

  it('sometimes fly about when shot, without going through anything, and then explode', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { sim, player, tx, ty, setPierced } = setUp(5);
      setPierced(true);
      for (let i = 0; sim.looseBarrels.length === 0 && i < 40; i++) sim.step(new Map([[player.id, { ...idle, fire: i === 0 }]]));
      expect([...sim.world.props]).toHaveLength(0);
      Object.assign(sim, { rng: createRng(seed) });
      const [barrel] = sim.looseBarrels;
      expect(Math.cos(barrel.heading)).toBeGreaterThan(0.5); // away from the shot
      for (let y = -2; y <= 2; y++) for (let x = 1; x <= 12; x++) sim.world.set(tx + x, ty + y, Tile.Floor);

      let travelled = 0;
      const events: SimEvent[] = [];
      while (sim.looseBarrels.length > 0) {
        const { x, y } = barrel;
        events.push(...sim.step(new Map()));
        travelled += Math.hypot(barrel.x - x, barrel.y - y);
        for (const dx of [-4.9, 4.9]) {
          for (const dy of [-4.9, 4.9]) {
            expect(sim.world.isSolid(Math.floor((barrel.x + dx) / TILE_SIZE), Math.floor((barrel.y + dy) / TILE_SIZE))).toBe(false);
          }
        }
      }
      expect(travelled).toBeGreaterThan(TILE_SIZE * 5);
      expect(events.filter((e) => e.type === 'explosion')).toHaveLength(1);
    }
  });

  it('can be shot down while flying about', () => {
    const { setPierced, shootUntilQuiet } = setUp(2);
    setPierced(true);
    const ticks = shootUntilQuiet(12);
    expect(ticks).toHaveLength(1);
    expect(ticks[0]).toBeLessThan(BARREL_BURN_TICKS);
  });

  it('set each other off one after another, but only within range', () => {
    const { sim, shootUntilQuiet } = setUp(5, 7, 9, 13);
    const [first, second, third, ...rest] = shootUntilQuiet();
    expect(second).toBe(first + BARREL_FUSE_TICKS + 1);
    expect(third).toBe(second + BARREL_FUSE_TICKS + 1);
    expect(rest).toEqual([]);
    expect([...sim.world.props]).toHaveLength(1);
  });

  it('are on every map in small groups, away from the spawn and off the paths', () => {
    for (const seed of SEEDS) {
      const { world, spawn } = mapFor(seed);
      const barrels = [...world.props].filter((p) => p.kind === 'barrel');
      expect(barrels.length, `seed ${seed}`).toBeGreaterThan(0);
      expect(barrels.length, `seed ${seed}`).toBeLessThanOrEqual(21);
      for (const a of barrels) {
        expect([Tile.Floor, Tile.Grass]).toContain(world.get(a.tx, a.ty));
        expect(Math.hypot(a.tx - spawn.tx, a.ty - spawn.ty), `seed ${seed}`).toBeGreaterThan(5);
        const near = barrels.filter((b) => Math.hypot(a.tx - b.tx, a.ty - b.ty) < 5);
        expect(near.length, `seed ${seed}`).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe('npcs', () => {
  it('wander about without ever ending up inside something', () => {
    let walked = 0;
    let total = 0;
    for (const seed of SEEDS.slice(0, 15)) {
      const sim = new Simulation(seed);
      expect(sim.npcs.length, `seed ${seed}`).toBeGreaterThan(0);
      const starts = sim.npcs.map(({ x, y }) => ({ x, y }));
      for (let i = 0; i < 1200; i++) {
        sim.step(new Map());
        for (const { x, y } of sim.npcs) {
          for (const [dx, dy] of [[-4.9, -4.9], [4.9, -4.9], [-4.9, 4.9], [4.9, 4.9]]) {
            const tile = [Math.floor((x + dx) / TILE_SIZE), Math.floor((y + dy) / TILE_SIZE)] as const;
            if (!sim.world.isDryLand(...tile)) throw new Error(`seed ${seed}: npc inside a wall or lake`);
          }
        }
      }
      sim.npcs.forEach(({ x, y }, i) => {
        total++;
        if (Math.hypot(x - starts[i].x, y - starts[i].y) > TILE_SIZE) walked++;
      });
    }
    expect(walked).toBeGreaterThan(total * 0.7);
  });

  it('behave the same way every time for the same seed', () => {
    const run = () => {
      const sim = new Simulation(5);
      for (let i = 0; i < 600; i++) sim.step(new Map());
      return sim.npcs;
    };
    expect(run()).toEqual(run());
  });

  /** A player with one npc standing three tiles to the right, in the open. */
  function setUp() {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE);
    const ty = Math.floor(player.y / TILE_SIZE);
    for (const prop of [...sim.world.props]) sim.world.damageProp(prop, 999);
    for (let y = -4; y <= 4; y++) for (let x = -1; x <= 20; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    const npc = sim.npcs[0];
    sim.npcs = [npc];
    Object.assign(npc, { x: player.x + 48, y: player.y, route: [], ticksUntilDecision: 1000 });
    const shoot = (ticks: number) => {
      const events = sim.step(new Map([[player.id, { ...idle, fire: true }]]));
      for (let i = 0; i < ticks; i++) events.push(...sim.step(new Map()));
      return events;
    };
    return { sim, player, npc, shoot };
  }

  it('lose health and run away when shot', () => {
    const { player, npc, shoot } = setUp();
    const events = shoot(100);
    expect(events.some((e) => e.type === 'npcHurt')).toBe(true);
    expect(npc.hp).toBe(NPC_MAX_HP - 1);
    expect(Math.hypot(npc.x - player.x, npc.y - player.y)).toBeGreaterThan(80);
  });

  /** As above, in a clearing walled off from the rest of the map, with the npc's position measured in tiles from the player. */
  function setUpYard(npcX: number, npcY: number) {
    const { sim, player, npc } = setUp();
    const { world } = sim;
    const [tx, ty] = [Math.floor(player.x / TILE_SIZE), Math.floor(player.y / TILE_SIZE)];
    for (let y = -12; y <= 12; y++) {
      for (let x = -4; x <= 24; x++) {
        const isEdge = Math.abs(y) === 12 || x === -4 || x === 24;
        world.set(tx + x, ty + y, isEdge ? Tile.Bedrock : Tile.Floor);
      }
    }
    for (const prop of [...world.props]) world.removeProp(prop);
    world.buildings.length = 0;
    world.rooms.length = 0;
    const at = (x: number, y: number) => ({ x: (tx + x + 0.5) * TILE_SIZE, y: (ty + y + 0.5) * TILE_SIZE });
    Object.assign(npc, at(npcX, npcY), { home: { ...at(npcX, npcY), radius: 80 }, house: null });
    /** A plain house with its door in the middle of the bottom wall. */
    const build = (x: number, y: number) => {
      const house = { x: tx + x, y: ty + y, width: 7, height: 6 };
      for (let j = 0; j < 6; j++) {
        for (let i = 0; i < 7; i++) {
          const isWall = i === 0 || j === 0 || i === 6 || j === 5;
          world.set(house.x + i, house.y + j, isWall ? Tile.Brick : Tile.WoodFloor);
        }
      }
      const door = { tx: house.x + 3, ty: house.y + 5 };
      world.set(door.tx, door.ty, Tile.Door);
      world.buildings.push(house);
      return { house, door };
    };
    const wait = (ticks: number) => {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) events.push(...sim.step(new Map()));
      return events;
    };
    const fire = (aim: number) => sim.step(new Map([[player.id, { ...idle, fire: true, aim }]]));
    const tile = () => [Math.floor(npc.x / TILE_SIZE), Math.floor(npc.y / TILE_SIZE)] as const;
    return { sim, world, player, npc, at, build, wait, fire, tile, tx, ty };
  }

  it('hide in a house with the door shut when they hear a shot, then go home', () => {
    const { world, npc, build, wait, fire, tile } = setUpYard(5, 3);
    const { house, door } = build(10, -5);
    fire(Math.PI); // the other way
    wait(360);
    expect(contains(house, ...tile())).toBe(true);
    expect(world.get(door.tx, door.ty)).toBe(Tile.Door);
    expect(npc.hp).toBe(NPC_MAX_HP);
    wait(2400);
    expect(world.buildingAt(...tile())).toBeUndefined();
    expect(Math.hypot(npc.x - npc.home.x, npc.y - npc.home.y)).toBeLessThan(npc.home.radius + 8);
    expect(world.get(door.tx, door.ty)).toBe(Tile.Door);
  });

  it('give some villagers a house near them, and leave others without', () => {
    let housed = 0;
    let unhoused = 0;
    for (const seed of SEEDS.slice(0, 30)) {
      const { npcs, world } = new Simulation(seed);
      for (const { house, home } of npcs) {
        if (!house) {
          unhoused++;
          continue;
        }
        housed++;
        expect(world.buildings).toContain(house);
        expect(npcs.filter((other) => other.house === house).length).toBeLessThanOrEqual(2);
        const middle = { x: (house.x + house.width / 2) * TILE_SIZE, y: (house.y + house.height / 2) * TILE_SIZE };
        expect(Math.hypot(middle.x - home.x, middle.y - home.y)).toBeLessThanOrEqual(home.radius);
      }
    }
    expect(housed).toBeGreaterThan(unhoused / 2);
    expect(unhoused).toBeGreaterThan(housed / 3);
  });

  it('stay in or around their own house until it is wrecked', () => {
    const { world, npc, build, wait, tile } = setUpYard(5, 3);
    const { house } = build(10, -5);
    const other = build(1, -9).house;
    npc.house = house;
    npc.ticksUntilDecision = 0;
    let [inside, outside] = [0, 0];
    wait(1200);
    for (let i = 0; i < 400; i++) {
      wait(60);
      expect(contains(other, ...tile())).toBe(false);
      if (contains(house, ...tile())) inside++;
      else outside++;
      const centre = { x: (house.x + 3.5) * TILE_SIZE, y: (house.y + 3) * TILE_SIZE };
      expect(Math.hypot(npc.x - centre.x, npc.y - centre.y)).toBeLessThan(10 * TILE_SIZE);
    }
    expect(inside).toBeGreaterThan(80);
    expect(outside).toBeGreaterThan(40);

    // One hole isn't enough to move out.
    world.set(house.x, house.y + 2, Tile.WoodFloor);
    wait(3000);
    expect(npc.house).toBe(house);
    for (let i = 0; i < 7; i++) world.set(house.x + i, house.y, Tile.WoodFloor);
    wait(3000);
    expect(npc.house).toBeNull();
    for (let i = 0; i < 50; i++) {
      wait(60);
      expect(contains(house, ...tile())).toBe(false);
    }
  });

  it('shelter in the nearest house when their own is too far off', () => {
    const { npc, build, wait, fire, tile } = setUpYard(5, 3);
    const own = build(16, -10).house;
    const near = build(7, -3).house;
    npc.house = own;
    fire(Math.PI);
    wait(360);
    expect(contains(near, ...tile())).toBe(true);
    expect(npc.house).toBe(own);
  });

  it('do not hide in a house with a hole in it', () => {
    const { world, build, wait, fire, tile } = setUpYard(5, 3);
    const { house } = build(10, -5);
    world.set(house.x, house.y + 2, Tile.WoodFloor);
    fire(Math.PI);
    wait(360);
    expect(contains(house, ...tile())).toBe(false);
  });

  it('get out of sight if there is no house, even if that means going round something', () => {
    const { world, player, npc, wait, fire, tx, ty } = setUpYard(4, 0);
    for (let y = -6; y <= 6; y++) world.set(tx + 9, ty + y, Tile.Stone);
    fire(Math.PI);
    wait(300);
    expect(canSee(world, npc, player)).toBe(false);
    expect(npc.isPanicking).toBe(false);
  });

  it('leave a house if the danger follows them in', () => {
    const { player, npc, build, wait, fire, tile } = setUpYard(5, 3);
    const { house } = build(10, -5);
    fire(Math.PI);
    wait(360);
    expect(contains(house, ...tile())).toBe(true);
    const inside = { x: (house.x + 1.5) * TILE_SIZE, y: (house.y + 1.5) * TILE_SIZE };
    Object.assign(player, inside);
    npc.x = (house.x + 5.5) * TILE_SIZE;
    fire(-Math.PI / 2);
    wait(240);
    expect(contains(house, ...tile())).toBe(false);
  });

  describe('while frightened', () => {
    /** A villager hiding in a house, and ways to move the player about without a sound. */
    function setUpHiding() {
      const yard = setUpYard(5, 3);
      const { house, door } = yard.build(10, -5);
      yard.fire(Math.PI);
      yard.wait(300);
      expect(contains(house, ...yard.tile())).toBe(true);
      const putPlayer = (tx: number, ty: number) => Object.assign(yard.player, { x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE });
      const isHiding = () => contains(house, ...yard.tile());
      return { ...yard, house, door, putPlayer, isHiding };
    }

    it('run out of a house that a player quietly walks into', () => {
      for (const [x, y] of [[1, 1], [3, 2], [5, 4], [3, 4]]) {
        const { house, putPlayer, isHiding, wait, npc, player } = setUpHiding();
        putPlayer(house.x + x, house.y + y);
        wait(200);
        expect(isHiding(), `player at ${x},${y}`).toBe(false);
        expect(Math.hypot(npc.x - player.x, npc.y - player.y)).toBeGreaterThan(5 * TILE_SIZE);
      }
    });

    it('back away from a player in the doorway, and get out once there is room', () => {
      const { world, house, door, putPlayer, isHiding, wait, npc, player } = setUpHiding();
      world.toggleDoor(door.tx, door.ty);
      putPlayer(door.tx, door.ty);
      for (let i = 0; i < 20; i++) {
        wait(10);
        expect(isHiding()).toBe(true);
      }
      expect(Math.hypot(npc.x - player.x, npc.y - player.y)).toBeGreaterThan(3 * TILE_SIZE);
      putPlayer(house.x + 1, house.y + 2);
      wait(200);
      expect(isHiding()).toBe(false);
    });

    it('stay put if a player only looks in through the window', () => {
      const { world, house, putPlayer, isHiding, wait, npc } = setUpHiding();
      for (let y = 1; y < 5; y++) world.set(house.x, house.y + y, Tile.Window);
      putPlayer(house.x - 2, house.y + 2);
      wait(1500);
      expect(isHiding()).toBe(true);
      expect(npc.fearTicks).toBeGreaterThan(0);
    });

    it('fear only the player who frightened them, and each player separately', () => {
      const { sim, house, player, isHiding, wait, npc, at } = setUpHiding();
      const friend = withGun(sim.addPlayer({ x: (house.x + 1.5) * TILE_SIZE, y: (house.y + 2.5) * TILE_SIZE }));
      wait(200);
      expect(isHiding()).toBe(true);
      expect(npc.fears.map(({ playerId }) => playerId)).toEqual([player.id]);

      // Until the friend does something too.
      sim.step(new Map([[friend.id, { ...idle, fire: true, aim: -Math.PI / 2 }]]));
      wait(200);
      expect(isHiding()).toBe(false);
      expect(npc.fears.map(({ playerId }) => playerId)).toContain(friend.id);

      // They get over the one they haven't seen, while still afraid of the other.
      npc.fears = [{ playerId: player.id, ticksLeft: 5 }, { playerId: friend.id, ticksLeft: 500 }];
      Object.assign(player, at(0, 0));
      Object.assign(friend, at(-2, -10));
      Object.assign(npc, at(22, 10), { route: [], isPanicking: false, reactTicks: 0, fearTicks: 500, danger: at(-2, -10) });
      wait(10);
      expect(npc.fears.map(({ playerId }) => playerId)).not.toContain(player.id);
    });

    it('know who was behind a fish, a rocket or a barrel', () => {
      for (const means of ['fishGrenade', 'rocketLauncher', 'barrel'] as const) {
        const { sim, world, player, npc, at, wait, tx, ty } = setUpYard(means === 'fishGrenade' ? 7 : 13, 0);
        withGun(sim.addPlayer(at(0, 8)));
        if (means === 'barrel') world.addProp('barrel', tx + 8, ty);
        if (means === 'rocketLauncher') world.set(tx + 9, ty, Tile.Bedrock);
        player.weapon = means === 'barrel' ? 'rocketLauncher' : means;
        sim.step(new Map([[player.id, { ...idle, fire: true }]]));
        npc.fears = []; // in case they noticed the shot itself
        for (let i = 0; i < 240 && npc.fears.length === 0; i++) wait(1);
        expect(npc.fears.map(({ playerId }) => playerId), means).toEqual([player.id]);
      }
    });

    it('keep running from a player who follows them, then calm down once left alone', () => {
      const { world, sim, player, npc, wait, fire, tx, ty } = setUpYard(4, 0);
      for (let y = -6; y <= 6; y++) world.set(tx + 9, ty + y, Tile.Stone);
      fire(Math.PI);
      wait(300);
      for (let i = 0; i < 4; i++) {
        // Walk up to wherever they've gone.
        const before = { x: npc.x, y: npc.y };
        const beside = [[-3, 0], [3, 0], [0, -3], [0, 3]].map(([dx, dy]) => ({ x: before.x + dx * TILE_SIZE, y: before.y + dy * TILE_SIZE }));
        Object.assign(player, beside.find((spot) => canSee(world, before, spot) && !world.isSolid(Math.floor(spot.x / TILE_SIZE), Math.floor(spot.y / TILE_SIZE))));
        wait(150);
        expect(Math.hypot(npc.x - before.x, npc.y - before.y)).toBeGreaterThan(2 * TILE_SIZE);
      }
      sim.removePlayer(player.id);
      wait(1000);
      expect(npc.fearTicks).toBe(0);
      expect(npc.danger).toBeNull();
      // And then a player who does nothing is nothing to worry about.
      withGun(sim.addPlayer({ x: npc.x + 20, y: npc.y }));
      wait(60);
      expect(npc.isPanicking).toBe(false);
    });
  });

  it('notice someone else being hurt only if they can see it', () => {
    for (const isHidden of [false, true]) {
      const { sim, world, npc, at, tx, ty, wait } = setUpYard(12, 0);
      if (isHidden) for (let y = -11; y <= 11; y++) world.set(tx + 10, ty + y, Tile.Stone);
      const victim = structuredClone({ ...npc, ...at(8, 0), id: 999, hp: 1 });
      victim.sickness.nauseaTicks = 0;
      sim.npcs.push(victim);
      sim.thrownSaws.push({ id: 998, ownerId: null, ...at(8, 0), vx: 0.2, vy: 0, ticksLeft: 2, isBloody: false, hitIds: [npc.id] });
      sim.tick = 1; // noises that go on for a while are only heard every few ticks, and this isn't one
      const events = sim.step(new Map());
      sim.thrownSaws = [];
      expect(events.some((e) => e.type === 'npcDied')).toBe(true);
      wait(40);
      expect(npc.isPanicking).toBe(!isHidden);
    }
  });

  it('take no notice of shots a long way off', () => {
    const { npc, wait, fire } = setUpYard(22, 9);
    fire(Math.PI);
    wait(40);
    expect(npc.danger).toBeNull();
  });

  it('die when their health runs out', () => {
    const { sim, npc, shoot } = setUp();
    npc.hp = 1;
    expect(shoot(20).some((e) => e.type === 'npcDied' && e.id === npc.id)).toBe(true);
    expect(sim.npcs).toHaveLength(0);
  });

  it('set off rockets, and die from a direct hit', () => {
    const { sim, player, shoot } = setUp();
    sim.step(new Map([[player.id, { ...idle, switchWeapon: true }]]));
    const types = shoot(30).map((e) => e.type);
    expect(types).toContain('explosion');
    expect(types).toContain('npcDied');
  });
});

describe('fish grenade', () => {
  /** A player holding a fish, in a big empty room with nobody else in it. */
  function setUp() {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    player.weapon = 'fishGrenade';
    const tx = Math.floor(player.x / TILE_SIZE);
    const ty = Math.floor(player.y / TILE_SIZE);
    for (const prop of [...sim.world.props]) sim.world.damageProp(prop, 999);
    for (let y = -6; y <= 6; y++) for (let x = -6; x <= 20; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    const [npc] = sim.npcs;
    sim.npcs = [];
    const run = (ticks: number, input: Partial<PlayerInput> = {}) => {
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) events.push(...sim.step(new Map([[player.id, { ...idle, ...input }]])));
      return events;
    };
    return { sim, player, npc, tx, ty, run };
  }

  it('releases a cloud that eventually clears', () => {
    const { sim, player, run } = setUp();
    run(1, { fire: true });
    expect(sim.grenades).toHaveLength(1);
    expect(run(100).filter((e) => e.type === 'gasReleased')).toHaveLength(1);
    expect(sim.grenades).toHaveLength(0);
    expect(sim.gasClouds[0].x - player.x).toBeGreaterThan(TILE_SIZE * 4);
    run(600);
    expect(sim.gasClouds).toHaveLength(0);
    expect(player.sickness.nauseaTicks).toBe(0);
  });

  it('bounces off walls but goes through windows', () => {
    const { sim, tx, ty, run } = setUp();
    sim.world.set(tx + 2, ty, Tile.Window);
    sim.world.set(tx + 4, ty, Tile.Stone);
    run(1, { fire: true });
    let farthest = 0;
    for (let i = 0; i < 70; i++) {
      run(1);
      farthest = Math.max(farthest, sim.grenades[0].x);
    }
    expect(sim.world.isSolid(tx + 2, ty)).toBe(false);
    expect(farthest).toBeGreaterThan((tx + 3) * TILE_SIZE);
    expect(farthest).toBeLessThan((tx + 4) * TILE_SIZE);
    expect(sim.world.getHp(tx + 4, ty)).toBe(6);
  });

  it('hurts npcs and makes them stop to vomit', () => {
    const { sim, player, npc, run } = setUp();
    Object.assign(npc, { x: player.x + 100, y: player.y, route: [], ticksUntilDecision: 1000 });
    sim.npcs = [npc];
    run(1, { fire: true });
    const events = run(400);
    expect(events.filter((e) => e.type === 'vomited').length).toBeGreaterThanOrEqual(1);
    expect(events.some((e) => e.type === 'npcHurt' || e.type === 'npcDied')).toBe(true);

    npc.sickness.retchTicks = 30;
    const { x, y } = npc;
    run(20);
    expect({ x: npc.x, y: npc.y }).toEqual({ x, y });
  });

  it('makes players sick too, and too busy retching to attack', () => {
    const { sim, player, run } = setUp();
    sim.gasClouds.push({ id: 999, ownerId: null, x: player.x, y: player.y, ticksLeft: 400 });
    expect(run(200).some((e) => e.type === 'vomited')).toBe(true);
    player.weapon = 'gun';
    player.sickness.retchTicks = 20;
    expect(run(15, { fire: true }).some((e) => e.type === 'shot')).toBe(false);
  });
});

describe('World.damage', () => {
  it('breaks wooden walls sooner than brick, which outlasts a direct rocket hit', () => {
    const world = new World(3, 3);
    const hitsToBreak = (tile: Tile, amount: number) => {
      world.set(1, 1, tile);
      for (let hits = 1; ; hits++) if (world.damage(1, 1, amount) === 'destroyed') return hits;
    };
    expect(hitsToBreak(Tile.WoodWall, 1)).toBeLessThan(hitsToBreak(Tile.Brick, 1));
    expect(hitsToBreak(Tile.WoodWall, BLAST.coreDamage)).toBe(1);
    expect(hitsToBreak(Tile.Brick, BLAST.coreDamage)).toBe(2);
    expect(world.get(1, 1)).toBe(Tile.WoodFloor);
  });

  it('breaks dirt once its hit points run out, and never breaks bedrock', () => {
    const world = new World(3, 3);
    world.set(1, 1, Tile.Dirt);
    expect(world.damage(1, 1, 1)).toBe('damaged');
    expect(world.damage(1, 1, 2)).toBe('destroyed');
    expect(world.isSolid(1, 1)).toBe(false);
    world.set(1, 1, Tile.Bedrock);
    expect(world.damage(1, 1, 255)).toBe('none');
    expect(world.damage(-1, 0, 1)).toBe('none');
  });
});

describe('Simulation', () => {
  it('stops players flush against walls in every direction', () => {
    for (const [moveX, moveY] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const sim = new Simulation(1);
      const player = withGun(sim.addPlayer());
      const tx = Math.floor(player.x / TILE_SIZE);
      const ty = Math.floor(player.y / TILE_SIZE);
      sim.world.set(tx + moveX, ty + moveY, Tile.Bedrock);
      const start = { x: player.x, y: player.y };
      for (let i = 0; i < 60; i++) sim.step(new Map([[player.id, { ...idle, moveX, moveY }]]));
      // Tile centre to tile edge is 8 px, less the 5 px half-width of the player.
      expect(player.x - start.x).toBeCloseTo(moveX * 3);
      expect(player.y - start.y).toBeCloseTo(moveY * 3);
    }
  });

  it('lets players shoot through destructible walls', () => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const ty = Math.floor(player.y / TILE_SIZE);
    sim.world.set(tx, ty, Tile.Dirt);
    const events: SimEvent[] = [];
    for (let i = 0; i < 20; i++) events.push(...sim.step(new Map([[player.id, { ...idle, fire: true }]])));
    expect(events).toContainEqual({ type: 'tileDestroyed', tx, ty, tile: Tile.Dirt });
    expect(sim.world.isSolid(tx, ty)).toBe(false);
  });

  describe('doors', () => {
    /** A player with a closed door directly to the right. */
    function setUp() {
      const sim = new Simulation(1);
      const player = withGun(sim.addPlayer());
      const tx = Math.floor(player.x / TILE_SIZE) + 1;
      const ty = Math.floor(player.y / TILE_SIZE);
      sim.world.set(tx, ty, Tile.Door);
      const act = (input: Partial<PlayerInput>, ticks = 1) => {
        const events: SimEvent[] = [];
        for (let i = 0; i < ticks; i++) events.push(...sim.step(new Map([[player.id, { ...idle, ...input }]])));
        return events;
      };
      return { sim, player, tx, ty, act };
    }

    it('block players until opened, and can be closed again', () => {
      const { sim, player, tx, ty, act } = setUp();
      act({ moveX: 1 }, 20);
      expect(sim.world.get(tx, ty)).toBe(Tile.Door);
      expect(Math.floor(player.x / TILE_SIZE)).toBe(tx - 1);
      expect(act({ interact: true })).toEqual([{ type: 'doorToggled', tx, ty }]);
      expect(sim.world.get(tx, ty)).toBe(Tile.DoorOpen);
      act({ interact: true });
      expect(sim.world.get(tx, ty)).toBe(Tile.Door);
    });

    it('work the same between rooms', () => {
      const { sim, tx, ty, act } = setUp();
      sim.world.set(tx, ty, Tile.InnerDoor);
      expect(act({ interact: true })).toEqual([{ type: 'doorToggled', tx, ty }]);
      expect(sim.world.get(tx, ty)).toBe(Tile.InnerDoorOpen);
      act({ interact: true });
      expect(sim.world.get(tx, ty)).toBe(Tile.InnerDoor);
    });

    it("can't be closed on someone in the doorway", () => {
      const { sim, player, tx, ty, act } = setUp();
      act({ interact: true });
      act({ moveX: 1 }, 8);
      expect(Math.floor(player.x / TILE_SIZE)).toBe(tx);
      expect(act({ interact: true })).toEqual([]);
      expect(sim.world.get(tx, ty)).toBe(Tile.DoorOpen);
    });

    it('are out of reach from a distance', () => {
      const { player, act } = setUp();
      player.x -= TILE_SIZE;
      expect(act({ interact: true })).toEqual([]);
    });

    it('keep their damage when opened and closed', () => {
      const { sim, tx, ty, act } = setUp();
      sim.world.damage(tx, ty, 2);
      act({ interact: true });
      act({ interact: true });
      expect(sim.world.getHp(tx, ty)).toBe(1);
    });
  });

  it('breaks windows with a single shot', () => {
    const sim = new Simulation(1);
    const player = withGun(sim.addPlayer());
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const ty = Math.floor(player.y / TILE_SIZE);
    sim.world.set(tx, ty, Tile.Window);
    sim.step(new Map([[player.id, { ...idle, fire: true }]]));
    for (let i = 0; i < 5; i++) sim.step(new Map());
    expect(sim.world.get(tx, ty)).toBe(Tile.WoodFloor);
  });

  it('moves two players independently', () => {
    const sim = new Simulation(1);
    const a = withGun(sim.addPlayer());
    const b = withGun(sim.addPlayer());
    const startX = b.x;
    sim.step(new Map([[a.id, { ...idle, moveX: 1 }]]));
    expect(a.x).toBeGreaterThan(startX);
    expect(b.x).toBe(startX);
  });
});
