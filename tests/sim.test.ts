import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/sim/generate';
import { PROP_TYPES } from '../src/sim/props';
import { Simulation, type PlayerInput, type SimEvent } from '../src/sim/simulation';
import { Tile, TILE_SIZE, World } from '../src/sim/world';

const SEEDS = Array.from({ length: 100 }, (_, i) => i * 7919);
const idle: PlayerInput = { moveX: 0, moveY: 0, aim: 0, fire: false, interact: false };

const isSolidProp = (world: World, x: number, y: number) => {
  const prop = world.propAt(x, y);
  return prop !== undefined && PROP_TYPES[prop.kind].solid;
};

/** Somewhere a player can walk without breaking anything. */
const passable = (world: World, x: number, y: number) =>
  (!world.isSolid(x, y) || world.get(x, y) === Tile.Door) && !isSolidProp(world, x, y);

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
      const { world, spawn } = generateMap(seed);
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
    for (const seed of SEEDS) {
      const { world, buildings } = generateMap(seed);
      expect(buildings.length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      for (const { x, y, width, height } of buildings) {
        for (const size of [width, height]) {
          expect(size).toBeGreaterThanOrEqual(5);
          expect(size).toBeLessThanOrEqual(8);
        }
        const count = { [Tile.Brick]: 0, [Tile.Window]: 0, [Tile.Door]: 0 } as Record<number, number>;
        for (let ty = y; ty < y + height; ty++) {
          for (let tx = x; tx < x + width; tx++) {
            const wall = tx === x || ty === y || tx === x + width - 1 || ty === y + height - 1;
            if (wall) count[world.get(tx, ty)]++;
            else expect(world.get(tx, ty)).toBe(Tile.WoodFloor);
          }
        }
        expect(count[Tile.Door]).toBe(1);
        expect(count[Tile.Brick] + count[Tile.Window] + 1).toBe(2 * (width + height) - 4);
        if (count[Tile.Window] > 0) windowed++;
        else windowless++;
      }
    }
    expect(windowed).toBeGreaterThan(windowless);
    expect(windowless).toBeGreaterThan(0);
  });
});

describe('props', () => {
  it('stand on open floor, with every kind present and only some lamps flickering', () => {
    for (const seed of SEEDS) {
      const { world } = generateMap(seed);
      const props = [...world.props];
      for (const { tx, ty } of props) expect(world.get(tx, ty)).toBe(Tile.Floor);
      const lamps = props.filter((p) => p.kind === 'lamp');
      expect(lamps.some((l) => l.flickers), `seed ${seed}`).toBe(true);
      expect(lamps.some((l) => !l.flickers), `seed ${seed}`).toBe(true);
      expect(props.some((p) => p.kind === 'bush'), `seed ${seed}`).toBe(true);
      expect(props.some((p) => p.kind === 'trashCan'), `seed ${seed}`).toBe(true);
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

describe('World.damage', () => {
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
