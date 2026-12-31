import { describe, expect, it } from 'vitest';
import { isNight } from '../src/sim/daylight';
import { generateMap } from '../src/sim/generate';
import { NPC_MAX_HP } from '../src/sim/npcs';
import { isLamp, PROP_TYPES } from '../src/sim/props';
import { Simulation, type PlayerInput, type SimEvent } from '../src/sim/simulation';
import { BLAST, WEAPON_ORDER } from '../src/sim/weapons';
import { isOutdoors, Tile, TILE_SIZE, World } from '../src/sim/world';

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
  (world.isDryLand(x, y) || world.get(x, y) === Tile.Door) && !isSolidProp(world, x, y);

function snapshot(world: World): string {
  let out = '';
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) out += world.get(x, y);
  return out;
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
  it('are 5x5 to 8x8, fully walled, with exactly one door and sometimes windows', () => {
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
          expect(size).toBeLessThanOrEqual(8);
        }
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
            else expect(world.get(tx, ty)).toBe(Tile.WoodFloor);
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
        if (clustered) inside++;
        else outside++;
      }
    }
    expect(inside).toBeGreaterThan(outside * 2);
    expect(outside).toBeGreaterThan(0);
  });

  const isBeside = (b: { x: number; y: number; width: number; height: number }, tx: number, ty: number) =>
    tx >= b.x - 1 && tx <= b.x + b.width && ty >= b.y - 1 && ty <= b.y + b.height;

  it('puts most lamps by buildings, but not all of them', () => {
    let near = 0;
    let far = 0;
    for (const { world, layout } of maps) {
      for (const { kind, tx, ty } of world.props) {
        if (kind !== 'lamp') continue;
        if (layout.buildings.some((b) => isBeside(b, tx, ty))) near++;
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

  it('includes lakes, some with piers, and ruins', () => {
    let piers = 0;
    let ruins = 0;
    for (const { world, layout } of maps) {
      ruins += layout.ruins.length;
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
    expect(ruins).toBeGreaterThan(0);
  });
});

describe('water', () => {
  it('slows players down, and lets bullets over', () => {
    const sim = new Simulation(1);
    const player = sim.addPlayer();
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
  it('stand on open floor, with every kind present and only some lamps flickering', () => {
    for (const seed of SEEDS) {
      const { world } = mapFor(seed);
      const props = [...world.props];
      for (const { kind, tx, ty } of props) {
        const indoors = ['table', 'chair', 'floorLamp'].includes(kind);
        if (indoors) expect(world.get(tx, ty)).toBe(Tile.WoodFloor);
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
    const player = sim.addPlayer();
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
          if (world.get(nx, ny) !== Tile.Path || reached.has(`${nx},${ny}`)) continue;
          reached.add(`${nx},${ny}`);
          queue.push([nx, ny]);
        }
      }
      for (const { tx, ty } of layout.clearings) expect(reached, `seed ${seed}`).toContain(`${tx},${ty}`);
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
        if (tables.length === 2) {
          twoTables++;
          const [a, b] = tables;
          expect(Math.hypot(a.tx - b.tx, a.ty - b.ty), `seed ${seed}`).toBeGreaterThanOrEqual(4);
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
    expect([...seen].sort()).toEqual(['chair', 'floorLamp', 'table']);
    expect(furnished).toBeGreaterThan(empty);
    expect(twoTables).toBeGreaterThan(0);
    expect(empty).toBeGreaterThan(0);
  });
});

describe('sitting', () => {
  /** A player in an open room, with a chair on the tile to their right. */
  function setUp() {
    const sim = new Simulation(1);
    const player = sim.addPlayer();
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
    const friend = sim.addPlayer();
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
    const player = sim.addPlayer();
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const lamp = sim.world.addProp(kind, tx, Math.floor(player.y / TILE_SIZE));
    const use = () => sim.step(new Map([[player.id, { ...idle, interact: true }]]));
    expect(use()).toEqual([{ type: 'lampToggled', id: lamp.id }]);
    expect(lamp.on).toBe(false);
    use();
    expect(lamp.on).toBe(true);
  });
});

describe('rocket launcher', () => {
  /** A player with a rocket launcher, in a solid block of one material but for the row they're in. */
  function setUp(material: Tile) {
    const sim = new Simulation(1);
    const player = sim.addPlayer();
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

  it('is reached by switching weapons, which cycles back to the gun', () => {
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
    const player = sim.addPlayer();
    const tx = Math.floor(player.x / TILE_SIZE);
    const ty = Math.floor(player.y / TILE_SIZE);
    for (const prop of [...sim.world.props]) sim.world.damageProp(prop, 999);
    for (let y = -4; y <= 4; y++) for (let x = -1; x <= 20; x++) sim.world.set(tx + x, ty + y, Tile.Floor);
    const npc = sim.npcs[0];
    sim.npcs = [npc];
    Object.assign(npc, { x: player.x + 48, y: player.y, moveX: 0, moveY: 0, ticksUntilDecision: 1000 });
    const shoot = (ticks: number) => {
      const events = sim.step(new Map([[player.id, { ...idle, fire: true }]]));
      for (let i = 0; i < ticks; i++) events.push(...sim.step(new Map()));
      return events;
    };
    return { sim, player, npc, shoot };
  }

  it('lose health and run away when shot', () => {
    const { player, npc, shoot } = setUp();
    const events = shoot(60);
    expect(events.some((e) => e.type === 'npcHurt')).toBe(true);
    expect(npc.hp).toBe(NPC_MAX_HP - 1);
    expect(npc.x - player.x).toBeGreaterThan(80);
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
    const player = sim.addPlayer();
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
    Object.assign(npc, { x: player.x + 100, y: player.y, moveX: 0, moveY: 0, ticksUntilDecision: 1000 });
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
    sim.gasClouds.push({ id: 999, x: player.x, y: player.y, ticksLeft: 400 });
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
      const player = sim.addPlayer();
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
    const player = sim.addPlayer();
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
      const player = sim.addPlayer();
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
    const player = sim.addPlayer();
    const tx = Math.floor(player.x / TILE_SIZE) + 1;
    const ty = Math.floor(player.y / TILE_SIZE);
    sim.world.set(tx, ty, Tile.Window);
    sim.step(new Map([[player.id, { ...idle, fire: true }]]));
    for (let i = 0; i < 5; i++) sim.step(new Map());
    expect(sim.world.get(tx, ty)).toBe(Tile.WoodFloor);
  });

  it('moves two players independently', () => {
    const sim = new Simulation(1);
    const a = sim.addPlayer();
    const b = sim.addPlayer();
    const startX = b.x;
    sim.step(new Map([[a.id, { ...idle, moveX: 1 }]]));
    expect(a.x).toBeGreaterThan(startX);
    expect(b.x).toBe(startX);
  });
});
