import Phaser from 'phaser';
import type { Session } from '../net/sessions';
import type { Npc } from '../sim/npcs';
import { TICK_RATE, type Player, type PlayerInput, type SimEvent, type Simulation } from '../sim/simulation';
import { isNight } from '../sim/daylight';
import { facingStep, footKind, groundTile, isBench, isEquipment, isFence, isFoot, isLamp, isSwitchable, PROP_TYPES, type Prop, type PropKind } from '../sim/props';
import { WEAPONS } from '../sim/weapons';
import { isClosedDoor, Tile, TILE_SIZE } from '../sim/world';
import type { CharacterView } from './CharacterView';
import { rugTexture } from './rugArt';
import { rubbleTexture } from './rubbleArt';
import { barrelFlameTexture, campfireTexture, switchTexture, propTexture, tvTexture } from './propArt';
import { FarmLights } from './FarmLights';
import { FARM_FRAMES, fenceLook, FenceSide } from './farmArt';
import { Ambience } from './Ambience';
import { isInLampReach, paintRoomLight, type RoomLight } from './roomLight';
import { showHearts } from './hearts';
import { Minimap } from './Minimap';
import { Darkness, type Glow } from './Darkness';
import { GasView } from './GasView';
import { GrenadeView } from './GrenadeView';
import { LooseBarrelView } from './LooseBarrelView';
import { ThrownSawView } from './ThrownSawView';
import { NpcView } from './NpcView';
import { Shadow } from './shadows';
import { PlayerView } from './PlayerView';
import { createTextures, debrisKey, PROP_KINDS, swayTexture } from './textures';
import { EXPLOSION_FRAMES, HELD_WEAPONS } from './weaponArt';
import { blendFrame, BLENDING_ROCKS, doorColor, hash, suitsRug, tileFrame, WALL_TILES, WATER_PHASES } from './tileset';

const FADE_MS = 450; // to black and back, around a restart
const WATER_STEP_MS = 420;
const TICK_MS = 1000 / TICK_RATE;
const MAX_FRAME_MS = 100; // after a stall, slow down rather than run a burst of ticks
const SCREEN_SHAKE = 0.2; // scales every shake; 0 turns it off
const MUZZLE_BLEND_TICKS = 8; // how long a shot takes to drift from the barrel onto its true path
const MAX_SCORCH_MARKS = 40;
const HIDDEN_BY_TREE_ALPHA = 0.4; // so that you can see yourself behind one
const MAX_PUDDLES = 60;
const MAX_SPLATS = 70;
const SAW_SMOKE_MS = 130; // between puffs, on average
const PIXELS_TALL = 260; // roughly how much of the world is visible vertically

const DEPTH = { rug: 0.4, scorch: 0.5, rubble: 0.55, puddle: 0.6, light: 1, shadow: 1.5, body: 2, bullet: 9, entity: 10, debris: 11, gas: 11.5, darkness: 11.8, halo: 12, explosion: 13, prompt: 14 };
/** Things standing lower on the screen are in front. */
const entityDepth = (feetY: number) => DEPTH.entity + feetY / 10000;

interface Light {
  height: number; // above the prop's feet
  /** How far it pushes back the darkness. */
  glow: { color: number; scale: number };
  /** For lights whose pool and glow are shaped by the walls around them: see roomLight.ts. */
  room?: RoomLight & { tint: number; alpha: number };
  halo?: string; // texture
  pool?: string; // texture
  poolScale?: number;
}

const LIGHTS: Partial<Record<PropKind, Light>> = {
  lamp: { height: 33, glow: { color: 0xffd9a0, scale: 1.1 } },
  floorLamp: {
    height: 20,
    glow: { color: 0xffd090, scale: 1 },
    room: { reach: 1, spills: true, tint: 0xffc468, alpha: 0.25 },
  },
  fridge: {
    height: 9,
    glow: { color: 0x265a80, scale: 1 },
    room: { reach: 0.55, spills: false, tint: 0x48b4ff, alpha: 0.15 },
    halo: 'cold-halo',
  },
  tv: {
    height: 13,
    glow: { color: 0x3a5f82, scale: 1 },
    room: { reach: 0.5, spills: false, tint: 0x78b0f0, alpha: 0.13 },
    halo: 'cold-halo',
  },
  sconce: {
    height: 5,
    glow: { color: 0xe0b078, scale: 1 },
    room: { reach: 0.55, spills: false, tint: 0xffb860, alpha: 0.22 },
  },
  campfire: { height: 8, glow: { color: 0xffb070, scale: 1.15 } },
  mushroom: { height: 5, glow: { color: 0x2f7c86, scale: 0.42 }, pool: 'spore-pool', halo: 'spore-halo' }, // only at night
  barrel: { height: 20, glow: { color: 0xffa060, scale: 0.7 }, poolScale: 0.7 },
};
/** Around each player, so that they can always see what they're doing. */
const PLAYER_GLOW = { color: 0x8c8894, scale: 0.8 };
/** Where the bottom middle of a prop's picture goes. */
function footOf(prop: Prop): { x: number; feetY: number } {
  const x = (prop.tx + 0.5) * TILE_SIZE;
  const middleY = (prop.ty + 0.5) * TILE_SIZE;
  if (prop.kind === 'lilyPad') return { x, feetY: middleY + 5 };
  if (isFence(prop.kind)) return { x, feetY: middleY + 8 }; // wherever it's drawn standing, they line up by tile
  if (prop.kind !== 'sconce') return { x, feetY: middleY + PROP_TYPES[prop.kind].halfHeight };
  // On the front of the wall, or sticking out from its side.
  const { dx } = facingStep(prop.facing);
  return { x: x + dx * 12, feetY: middleY + (dx === 0 ? 7 : 5) };
}
/** What can't be seen to cast a shadow. */
const SHADOWLESS: ReadonlySet<PropKind> = new Set(['campfire', 'sconce', 'reeds', 'lilyPad', 'fenceAcross', 'fenceDown', 'fenceCorner']);
const roomLightTexture = (prop: Prop) => `roomLight-${prop.id}`;
const SWAY_STEP_MS = 420;
const RUSTLE_EVERY = 11; // px walked through grass
const GRASS_BITS = [0x4a6e45, 0x6f9a58, 0x3b5a3c];
const LEAF_BITS = [0x7fb85c, 0x4f8a43];
const LEAK_MS = 2600; // how long broken plumbing sprays for
const LEAK_SPURT_MS = 130;
const FIRE_STEP_MS = 110;
const TV_STEP_MS = 1600; // slow, as its light shouldn't flash
/** How long each frame of these lasts. */
const MACHINE_STEP_MS: Partial<Record<PropKind, number>> = { serverRack: 900, mainframe: 350, computer: 1100, coolingUnit: 90 };
const BARREL_FLARE_MS = 1300; // how long until a burning barrel's flame grows
const DAY_FIRELIGHT = 0.5; // sunlight mostly drowns it out
/** From shots in flight. */
const BULLET_GLOW = { color: 0xffc060, scale: 0.28, alpha: 0.8 };
const ROCKET_GLOW = { color: 0xff9848, scale: 0.9, alpha: 1 };
const EXPLOSION_GLOW = { color: 0xffc890, scale: 1.8 };

/** What's on screen for one prop. Only lamps, fridges, TVs, mushrooms, campfires and barrels have lights. */
interface PropView {
  prop: Prop;
  image: Phaser.GameObjects.Image;
  texture: string; // what `image` shows when nothing's going on
  lights: Phaser.GameObjects.Image[];
  shadow?: Shadow;
  flame?: { image: Phaser.GameObjects.Image; litAt: number }; // on a burning barrel
}

interface BulletView {
  image: Phaser.GameObjects.Image;
  firedAt: number; // tick
  offsetX: number;
  offsetY: number;
  flame?: Phaser.GameObjects.Image; // the glow behind a rocket
  trail: number; // ms since the last puff of smoke, for rockets
}

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'E' | 'Q', Phaser.Input.Keyboard.Key>;

export interface GameSceneData {
  session: Session;
  onNewMapKey: () => void;
  /** For when everyone has fainted. */
  onLevelLost: () => void;
}

/** Draws a Simulation and feeds it local input. Game rules belong in src/sim. */
export class GameScene extends Phaser.Scene {
  sim!: Simulation;
  me!: Player;
  private session!: Session;
  private layer!: Phaser.Tilemaps.TilemapLayer;
  /** One for each of BLENDING_ROCKS, on top of `layer`. */
  private blendLayers!: Phaser.Tilemaps.TilemapLayer[];
  private night!: boolean;
  private darkness!: Darkness | null; // only at night
  /** Fading light from explosions. */
  private flashes!: Set<Phaser.GameObjects.Image>;
  private ambience!: Ambience;
  private farmLights!: FarmLights;
  private minimap!: Minimap;
  /** Indoor lights that have to be worked out again. */
  private staleRoomLights!: Set<PropView>;
  /** Where each character last disturbed a plant. */
  private rustledAt!: WeakMap<CharacterView, { x: number; y: number; bush?: number }>;
  private players!: Map<number, PlayerView>;
  private droplets!: Emitter;
  private bullets!: Map<number, BulletView>;
  private debris!: Map<Tile | PropKind, Emitter>;
  private npcs!: Map<number, NpcView>;
  private blood!: Emitter;
  private gasPuffs!: Emitter;
  private fishBits!: Emitter;
  private vomit!: Emitter;
  private grenades!: Map<number, GrenadeView>;
  private thrownSaws!: Map<number, ThrownSawView>;
  /** Blood flung in one direction by a chainsaw. */
  private spray!: Emitter;
  private splats: Phaser.GameObjects.Image[] = [];
  private looseBarrels!: Map<number, LooseBarrelView>;
  private gasClouds!: Map<number, GasView>;
  private puddles: Phaser.GameObjects.Image[] = [];
  private props!: Map<number, PropView>;
  private smoke!: Emitter;
  private fire!: Emitter;
  private scorchMarks: Phaser.GameObjects.Image[] = [];
  private weaponLabel = document.getElementById('weapon')!;
  private keys!: Keys;
  private prompt!: Phaser.GameObjects.Image;
  private pressed = { interact: false, switchWeapon: false };
  private waterTiles: [number, number][] = [];
  private waterPhase = 0;
  private accumulator = 0;
  private onLevelLost!: () => void;
  /** Kept when the scene restarts, so that the new level fades in. */
  private isBlack = false;
  /** Whether the mouse button has gone down since the last tick, however briefly. */
  private clicked = false;

  constructor() {
    super('game');
  }

  create({ session, onNewMapKey, onLevelLost }: GameSceneData): void {
    this.onLevelLost = onLevelLost;
    createTextures(this);

    this.session = session;
    this.sim = session.sim;
    this.me = session.me;
    this.accumulator = 0;
    this.bullets = new Map();
    this.showSeed(this.sim.seed);

    this.night = isNight(this.sim.seed);
    this.minimap = new Minimap(this.sim.world);
    this.createMap();
    this.layRugs();
    this.debris = new Map([...WALL_TILES, ...PROP_KINDS].map((source) => [source, this.createDebris(source)]));
    this.props = new Map([...this.sim.world.props].map((prop) => [prop.id, this.createProp(prop)]));
    this.smoke = this.createPuffs('smoke', { speed: 28, lifespan: 700 });
    this.fire = this.createPuffs('fire', { speed: 130, lifespan: 380 });
    this.scorchMarks = [];
    this.blood = this.createPuffs('blood', { speed: 60, lifespan: 420 });
    this.spray = this.createPuffs('blood', { speed: 135, lifespan: 480 });
    this.gasPuffs = this.createPuffs('gasPuff', { speed: 90, lifespan: 700 });
    this.fishBits = this.createPuffs('fishBit', { speed: 110, lifespan: 500 });
    this.vomit = this.createPuffs('vomitDrop', { speed: 35, lifespan: 350 });
    this.grenades = new Map();
    this.looseBarrels = new Map();
    this.thrownSaws = new Map();
    this.splats = [];
    this.gasClouds = new Map();
    this.puddles = [];
    this.npcs = new Map(
      this.sim.npcs.map((npc) => [npc.id, this.createNpc(npc)]),
    );
    this.droplets = this.createPuffs('droplet', { speed: 55, lifespan: 380 });
    this.players = new Map();
    this.syncPlayers();
    this.prompt = this.add.image(0, 0, 'prompt').setDepth(DEPTH.prompt).setVisible(false);

    this.setUpCamera();
    this.darkness = this.night ? new Darkness(this, DEPTH.darkness) : null;
    this.farmLights = new FarmLights(this, this.sim.world, this.sim.seed, DEPTH.light);
    this.flashes = new Set();
    this.staleRoomLights = new Set();
    this.rustledAt = new WeakMap();
    const depth = { bright: DEPTH.halo, air: DEPTH.debris, water: DEPTH.light };
    this.ambience = new Ambience(this, this.sim.world, this.sim.seed, this.night, depth);

    const keyboard = this.input.keyboard!;
    this.keys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,E,Q') as Keys;
    // Remembered until the next tick, so that quick taps between ticks aren't lost.
    this.pressed = { interact: false, switchWeapon: false };
    this.keys.E.on('down', () => (this.pressed.interact = true));
    this.keys.Q.on('down', () => (this.pressed.switchWeapon = true));
    this.clicked = false;
    this.input.on('pointerdown', () => (this.clicked = true));
    keyboard.on('keydown-R', onNewMapKey);
    keyboard.on('keydown-M', (event: KeyboardEvent) => event.repeat || this.minimap.toggle());
  }

  override update(time: number, delta: number): void {
    this.accumulator += Math.min(delta, MAX_FRAME_MS);
    const input = this.readInput();
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      for (const player of this.players.values()) player.beforeTick();
      for (const npc of this.npcs.values()) npc.beforeTick();
      Object.assign(input, this.pressed);
      input.fire = this.input.activePointer.isDown || this.clicked;
      this.clicked = false;
      this.pressed = { interact: false, switchWeapon: false };
      for (const event of this.session.advance(input)) this.handleEvent(event);
      if (this.sim.isOver) {
        this.onLevelLost();
        break;
      }
    }
    this.fade();
    showHearts(this.me.hp);
    this.drawEntities(this.accumulator / TICK_MS, delta);
    this.minimap.draw(this.sim.players, this.me, this.sim.npcs, this.cameras.main.worldView);
    this.animateLights(time);
    this.animateMachines(time);
    this.farmLights.update(time);
    this.animateWater(time);
    this.swayPlants(time);
    this.ambience.update(delta, this.props.values());
    this.darkness?.draw(this.glows(), this.me);
  }

  /** To black just before a player who has fainted gets up or the level restarts, and back in afterwards. */
  private fade(): void {
    const { me, sim } = this;
    const shouldBeBlack = me.faintTicks > 0 && sim.ticksUntilUp(me) * TICK_MS <= FADE_MS;
    if (shouldBeBlack === this.isBlack) return;
    this.isBlack = shouldBeBlack;
    const camera = this.cameras.main;
    if (shouldBeBlack) camera.fadeOut(FADE_MS);
    else camera.fadeIn(FADE_MS);
  }

  /** Everything giving off light at the moment. */
  private *glows(): Iterable<Glow> {
    for (const { body } of this.players.values()) yield { x: body.x, y: body.y - 8, alpha: 1, ...PLAYER_GLOW };
    for (const { flashGlow } of this.players.values()) if (flashGlow) yield flashGlow;
    for (const { image, flame } of this.bullets.values()) {
      yield { x: image.x, y: image.y, ...(flame ? ROCKET_GLOW : BULLET_GLOW) };
    }
    for (const { x, y, alpha } of this.flashes) yield { x, y, alpha, ...EXPLOSION_GLOW };
    yield* this.ambience.glows();
    yield* this.farmLights.glows();
    for (const { image } of this.looseBarrels.values()) yield { x: image.x, y: image.y, alpha: 1, ...LIGHTS.barrel!.glow };
    for (const { prop, lights: [pool] } of this.props.values()) {
      if (!pool?.visible) continue;
      const { glow, room } = LIGHTS[prop.kind]!;
      const texture = room ? roomLightTexture(prop) : undefined;
      yield { x: pool.x, y: pool.y, alpha: room ? 1 : pool.alpha, texture, ...glow };
    }
  }

  private readInput(): PlayerInput {
    const { W, A, S, D, UP, DOWN, LEFT, RIGHT } = this.keys;
    const axis = (negative: boolean, positive: boolean) => Number(positive) - Number(negative);
    const pointer = this.input.activePointer;
    const target = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    return {
      moveX: axis(A.isDown || LEFT.isDown, D.isDown || RIGHT.isDown),
      moveY: axis(W.isDown || UP.isDown, S.isDown || DOWN.isDown),
      aim: Math.atan2(target.y - this.me.y, target.x - this.me.x),
      // Set per tick in update()
      fire: false,
      interact: false,
      switchWeapon: false,
    };
  }

  private handleEvent(event: SimEvent): void {
    switch (event.type) {
      case 'shot':
        if (event.weapon === 'gun' || event.weapon === 'rocketLauncher') this.players.get(event.playerId)?.shoot(event.weapon, this.sim.tick);
        if (WEAPONS[event.weapon].explosive) {
          const muzzle = this.players.get(event.playerId)?.muzzle ?? event;
          this.smoke.explode(5, muzzle.x, muzzle.y);
          this.shake(80, 0.003);
        } else if (!WEAPONS[event.weapon].thrown) {
          this.shake(40, 0.0008);
        }
        break;
      case 'punched':
        this.players.get(event.playerId)?.punch();
        if (event.landed) this.shake(40, 0.0012);
        break;
      case 'gasReleased':
        this.gasPuffs.explode(26, event.x, event.y);
        if (event.from === 'fish') this.fishBits.explode(9, event.x, event.y);
        this.shake(120, 0.003);
        break;
      case 'vomited':
        this.addPuddle(event.x, event.y, event.facing);
        break;
      case 'playerHurt':
      case 'playerFainted':
        this.players.get(event.id)?.hurt();
        this.blood.explode(event.type === 'playerHurt' ? 5 : 10, event.x, event.y - 4);
        if (event.id === this.me.id) this.shake(120, 0.004);
        break;
      case 'npcHurt':
        this.npcs.get(event.id)?.hurt();
        this.blood.explode(5, event.x, event.y - 4);
        break;
      case 'npcDied':
        this.npcs.get(event.id)?.die(DEPTH.body);
        this.npcs.delete(event.id);
        this.blood.explode(14, event.x, event.y - 4);
        break;
      case 'sawed':
        this.sprayBlood(event.x, event.y, event.angle, event.killed);
        if (event.playerId !== null) this.players.get(event.playerId)?.bloodySaw();
        this.shake(60, 0.0015);
        break;
      case 'explosion':
        this.showExplosion(event.x, event.y);
        break;
      case 'bulletHit':
        this.scatterTile(event.tile, 3, event.x, event.y);
        break;
      case 'tileDamaged':
        this.refreshTile(event.tx, event.ty);
        break;
      case 'tileDestroyed':
        this.relightRooms(event.tx, event.ty);
        this.refreshAround(event.tx, event.ty);
        this.scatterTile(event.tile, 14, (event.tx + 0.5) * TILE_SIZE, (event.ty + 0.5) * TILE_SIZE);
        this.shake(90, 0.003);
        break;
      case 'propDamaged':
        this.debris.get(event.kind)?.explode(4, event.x, event.y);
        if (!footKind(event.kind) && !isBench(event.kind)) this.wobble(event.id); // its two halves would come apart
        break;
      case 'propDestroyed':
        this.debris.get(event.kind)?.explode(16, event.x, event.y);
        if (isEquipment(event.kind)) this.fire.explode(7, event.x, event.y - 6); // sparks
        this.leaveRubble(event.id);
        if (event.kind === 'toilet' || event.kind === 'bath') this.springLeak(event.id);
        this.removeProp(event.id);
        this.shake(60, 0.0015);
        break;
      case 'barrelPierced':
        this.removeProp(event.id);
        break;
      case 'doorToggled':
        this.relightRooms(event.tx, event.ty);
        this.refreshAround(event.tx, event.ty);
        break;
    }
  }

  /** Shakes don't interrupt each other, unless forced. */
  private shake(durationMs: number, intensity: number, force = false): void {
    this.cameras.main.shake(durationMs, intensity * SCREEN_SHAKE, force);
  }

  /** `alpha` is how far we are between the last tick and the next one. */
  private drawEntities(alpha: number, delta: number): void {
    this.syncPlayers();
    const isWading = (x: number, y: number) => this.sim.isWading(x, y);
    for (const view of this.players.values()) {
      const { seat } = view.player;
      view.update(alpha, seat ? this.sim.chairOf(seat) : undefined, isWading, delta, entityDepth);
      if (view.player.sawing && Math.random() < delta / SAW_SMOKE_MS) this.smoke.explode(1, view.body.x, view.body.y - 8);
    }

    this.fadeTrees(delta);
    for (const npc of this.npcs.values()) npc.update(alpha, delta, entityDepth);
    for (const view of [...this.players.values(), ...this.npcs.values()]) this.disturbPlants(view);

    syncViews(this.grenades, this.sim.grenades, (grenade) => new GrenadeView(this, grenade, DEPTH.body));
    for (const grenade of this.grenades.values()) grenade.update(alpha, entityDepth);
    const leaveTrail = (x: number, y: number) => {
      this.smoke.explode(1, x, y);
      this.fire.explode(1, x, y);
    };
    syncViews(this.looseBarrels, this.sim.looseBarrels, (barrel) => {
      return new LooseBarrelView(this, barrel, DEPTH.body, DEPTH.halo, leaveTrail);
    });
    for (const barrel of this.looseBarrels.values()) barrel.update(alpha, delta, entityDepth);
    syncViews(this.thrownSaws, this.sim.thrownSaws, (saw) => new ThrownSawView(this, saw, DEPTH.body));
    for (const saw of this.thrownSaws.values()) saw.update(alpha, delta, entityDepth);
    syncViews(this.gasClouds, this.sim.gasClouds, (cloud) => new GasView(this, cloud, DEPTH.gas));
    for (const cloud of this.gasClouds.values()) cloud.update(this.time.now);

    this.drawPrompt();
    const weaponName = WEAPONS[this.me.weapon].name;
    if (this.weaponLabel.textContent !== weaponName) this.weaponLabel.textContent = weaponName;

    const alive = new Set<number>();
    for (const bullet of this.sim.bullets) {
      alive.add(bullet.id);
      const behind = (1 - alpha) / TICK_RATE;
      const bulletX = bullet.x - bullet.vx * behind;
      const bulletY = bullet.y - bullet.vy * behind;
      let view = this.bullets.get(bullet.id);
      if (!view) {
        const image = this.add
          .image(0, 0, HELD_WEAPONS[bullet.weapon].shotKey)
          .setDepth(DEPTH.bullet)
          .setRotation(Math.atan2(bullet.vy, bullet.vx));
        // Bullets really start in line with the player's centre, which keeps aiming
        // exact. Start the picture at the barrel instead, then blend the two.
        const muzzle = this.players.get(bullet.ownerId)?.muzzle ?? { x: bulletX, y: bulletY };
        view = { image, firedAt: this.sim.tick, offsetX: muzzle.x - bulletX, offsetY: muzzle.y - bulletY, trail: 0 };
        if (WEAPONS[bullet.weapon].explosive) {
          view.flame = this.add.image(0, 0, 'light-halo').setDepth(DEPTH.halo).setBlendMode(Phaser.BlendModes.ADD);
        }
        this.bullets.set(bullet.id, view);
      }
      const blend = Math.max(0, 1 - (this.sim.tick - view.firedAt) / MUZZLE_BLEND_TICKS);
      view.image.setPosition(bulletX + view.offsetX * blend, bulletY + view.offsetY * blend);
      if (view.flame) {
        const { x, y, rotation } = view.image;
        view.flame.setPosition(x - Math.cos(rotation) * 7, y - Math.sin(rotation) * 7);
        // Leave a trail behind the tail, every few pixels whatever the frame rate.
        view.trail += delta;
        if (view.trail >= 25) {
          view.trail = 0;
          const angle = view.image.rotation;
          this.smoke.explode(1, view.image.x - Math.cos(angle) * 7, view.image.y - Math.sin(angle) * 7);
        }
      }
    }
    for (const [id, view] of this.bullets) {
      if (alive.has(id)) continue;
      view.image.destroy();
      view.flame?.destroy();
      this.bullets.delete(id);
    }
  }

  /** Kicks up bits of grass, and shakes bushes, as someone walks through them. */
  private disturbPlants(view: CharacterView): void {
    const { x, y } = view.body;
    const [tx, ty] = [Math.floor(x / TILE_SIZE), Math.floor((y - 3) / TILE_SIZE)];
    const prop = this.sim.world.propAt(tx, ty);
    const bush = prop?.kind === 'bush' ? prop.id : undefined;
    const last = this.rustledAt.get(view);
    if (last && bush === last.bush && Math.hypot(x - last.x, y - last.y) < RUSTLE_EVERY) return;
    this.rustledAt.set(view, { x, y, bush });
    if (!last) return; // they've only just appeared
    if (bush !== undefined && bush !== last.bush) {
      this.wobble(bush);
      this.ambience.rustle(x, y - 5, 5, LEAF_BITS);
    } else if (this.sim.world.get(tx, ty) === Tile.Grass) {
      this.ambience.rustle(x, y, 2, GRASS_BITS);
    }
  }

  /** Trees, bushes and reeds lean one way and the other, in waves that cross the map, with calm spells. */
  private swayPlants(time: number): void {
    for (const { prop, image, texture } of this.props.values()) {
      if (prop.kind !== 'tree' && prop.kind !== 'bush' && prop.kind !== 'reeds') continue;
      const across = prop.tx * 0.35 + prop.ty * 0.2;
      const windy = Math.sin(time / 4000 - across * 0.5) > -0.4;
      const step = Math.floor(time / SWAY_STEP_MS - across) & 3;
      const key = swayTexture(texture, windy ? [0, 1, 0, -1][step] : 0);
      if (image.texture.key !== key) image.setTexture(key);
    }
  }

  /** For when a wall or door changes, which can let light out of a house or shut it in. */
  private relightRooms(tx: number, ty: number): void {
    this.farmLights.relight(tx, ty);
    for (const view of this.props.values()) {
      if (LIGHTS[view.prop.kind]?.room && isInLampReach(groundTile(view.prop), tx, ty)) this.staleRoomLights.add(view);
    }
  }

  /** Makes any tree that the local player is behind see-through. */
  private fadeTrees(delta: number): void {
    for (const { prop, image } of this.props.values()) {
      if (prop.kind !== 'tree') continue;
      const behind =
        this.me.y < image.y && this.me.y > image.y - image.height && Math.abs(this.me.x - image.x) < image.width / 2;
      const target = behind ? HIDDEN_BY_TREE_ALPHA : 1;
      if (image.alpha !== target) image.setAlpha(Phaser.Math.Linear(image.alpha, target, Math.min(1, delta / 80)));
      if (Math.abs(image.alpha - target) < 0.02) image.setAlpha(target);
    }
  }

  /** Friends can come and go at any time. */
  private syncPlayers(): void {
    const { players } = this.sim;
    syncViews(this.players, players, (player) => {
      return new PlayerView(this, player, players.indexOf(player), this.droplets, this.night, DEPTH.shadow, DEPTH.halo);
    });
  }

  /** Shows the "E" key by whatever pressing it would affect. */
  private drawPrompt(): void {
    const target = this.sim.interactableInReach(this.me);
    this.prompt.setVisible(target !== null);
    if (target?.type === 'door') {
      // Above the door, or below it if that's where the player isn't.
      const doorY = (target.ty + 0.5) * TILE_SIZE;
      const offset = this.me.y < doorY - TILE_SIZE / 2 ? 15 : -15;
      this.prompt.setPosition((target.tx + 0.5) * TILE_SIZE, doorY + offset);
    } else if (target?.type === 'seat') {
      const { tx, ty } = target.prop;
      const height = footKind(target.prop.kind) ? 24 : 18;
      this.prompt.setPosition((tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE - height);
    } else if (target?.type === 'switch') {
      const { image } = this.props.get(target.prop.id)!;
      this.prompt.setPosition(image.x, image.y - image.height - 9); // just above it
    }
  }

  private createMap(): void {
    const { width, height } = this.sim.world;
    const map = this.make.tilemap({ tileWidth: TILE_SIZE, tileHeight: TILE_SIZE, width, height });
    const tileset = map.addTilesetImage('tiles', this.night ? 'tiles' : 'tiles-day', TILE_SIZE, TILE_SIZE)!;
    this.layer = map.createBlankLayer('world', tileset) as Phaser.Tilemaps.TilemapLayer;
    this.blendLayers = BLENDING_ROCKS.map(
      (rock) => map.createBlankLayer(`blend-${rock}`, tileset) as Phaser.Tilemaps.TilemapLayer,
    );
    this.waterTiles = [];
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) {
        this.refreshTile(tx, ty);
        if (this.sim.world.get(tx, ty) === Tile.Water) this.waterTiles.push([tx, ty]);
      }
    }
  }

  private layRugs(): void {
    const { world, seed } = this.sim;
    for (const { x, y, width, height } of world.rugs) {
      if (!suitsRug(world, x, y, seed)) continue;
      this.add.image(x * TILE_SIZE, y * TILE_SIZE, rugTexture(hash(x, y, seed), width, height)).setOrigin(0).setDepth(DEPTH.rug);
    }
  }

  private refreshTile(tx: number, ty: number): void {
    if (!this.sim.world.inBounds(tx, ty)) return;
    this.layer.putTileAt(tileFrame(this.sim.world, tx, ty, this.sim.seed, this.waterPhase), tx, ty);
    BLENDING_ROCKS.forEach((rock, i) => {
      this.blendLayers[i].putTileAt(blendFrame(this.sim.world, tx, ty, this.sim.seed, rock), tx, ty);
    });
  }

  /** For when a tile opens up: its neighbours' edges and shadows change too. */
  private refreshAround(tx: number, ty: number): void {
    this.minimap.refresh(tx, ty);
    this.refreshTile(tx, ty);
    this.refreshTile(tx, ty - 1);
    this.refreshTile(tx + 1, ty);
    this.refreshTile(tx, ty + 1);
    this.refreshTile(tx - 1, ty);
  }

  private createNpc(npc: Npc): NpcView {
    return new NpcView(this, npc, hash(npc.id, 0, this.sim.seed), DEPTH.halo, this.night, DEPTH.shadow);
  }

  /** A random number that picks a prop's look. Both halves of a bed or bath get the same. */
  private lookOf({ kind, tx, ty }: Prop): number {
    if (isFence(kind)) {
      const carriesOn = (x: number, y: number) => isFence(this.sim.world.propAt(x, y)?.kind ?? 'tree');
      const { Up, Right, Down, Left } = FenceSide;
      const sides =
        (carriesOn(tx, ty - 1) ? Up : 0) | (carriesOn(tx + 1, ty) ? Right : 0) | (carriesOn(tx, ty + 1) ? Down : 0) | (carriesOn(tx - 1, ty) ? Left : 0);
      return fenceLook(sides, hash(tx, ty, this.sim.seed));
    }
    return hash(tx, isFoot(kind) ? ty - 1 : ty, this.sim.seed);
  }

  private createProp(prop: Prop): PropView {
    const { x, feetY } = footOf(prop);
    const image = this.add
      .image(x, feetY, propTexture(prop, this.lookOf(prop)))
      .setOrigin(0.5, 1)
      .setDepth(prop.kind === 'lilyPad' ? DEPTH.puddle : entityDepth(feetY));
    const shadow = SHADOWLESS.has(prop.kind) ? undefined : this.castShadow(prop, image);
    const texture = image.texture.key;
    const light = LIGHTS[prop.kind];
    if (!light) return { prop, image, texture, lights: [], shadow };

    const lights = [
      light.room ? this.createRoomLight(prop, light.room) : this.add.image(x, feetY, light.pool ?? 'light-pool').setDepth(DEPTH.light).setScale(light.poolScale ?? 1),
      this.add.image(x, feetY - light.height, light.halo ?? 'light-halo').setDepth(DEPTH.halo),
    ];
    for (const image of lights) image.setBlendMode(Phaser.BlendModes.ADD).setVisible(prop.kind !== 'mushroom' || this.night);
    return { prop, image, texture, lights, shadow };
  }

  private createRoomLight(prop: Prop, light: NonNullable<Light['room']>): Phaser.GameObjects.Image {
    const { tx, ty } = groundTile(prop);
    paintRoomLight(this, roomLightTexture(prop), this.sim.world, tx, ty, light);
    return this.add
      .image((tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE, roomLightTexture(prop))
      .setDepth(DEPTH.light)
      .setTint(light.tint)
      .setAlpha(light.alpha);
  }

  private castShadow({ kind }: Prop, image: Phaser.GameObjects.Image): Shadow {
    const isTree = kind === 'tree';
    const footWidth = isTree ? 26 : 2 * (PROP_TYPES[kind].halfWidth + 3);
    const source = { texture: image.texture.key, frameWidth: image.width, frameHeight: image.height, footWidth };
    const shadow = new Shadow(this, source, this.night, DEPTH.shadow);
    shadow.place(image.x, image.y);
    return shadow;
  }

  /** There's at most one per prop on the map, so these can stay for good. */
  private leaveRubble(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    const { kind } = view.prop;
    if (kind === 'lilyPad' || kind === 'reeds') return; // it sinks
    const ground = groundTile(view.prop);
    this.add
      .image((ground.tx + 0.5) * TILE_SIZE, (ground.ty + 0.5) * TILE_SIZE, rubbleTexture(kind, this.lookOf(view.prop)))
      .setDepth(DEPTH.rubble);
  }

  /** Broken plumbing sprays for a while, and floods the floor around it. */
  private springLeak(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    const { tx, ty } = view.prop;
    const x = (tx + 0.5) * TILE_SIZE;
    const y = (ty + 0.5) * TILE_SIZE;
    this.droplets.explode(16, x, y);
    this.time.addEvent({ delay: LEAK_SPURT_MS, repeat: LEAK_MS / LEAK_SPURT_MS, callback: () => this.droplets.explode(3, x, y - 2) });
    [[0, 0], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy], i) => {
      if (this.sim.world.isSolid(tx + dx, ty + dy)) return;
      const puddle = this.add
        .image(x + dx * 12, y + 2 + dy * 10, `waterPuddle-${i % 3}`)
        .setDepth(DEPTH.rubble - 0.01) // so that the pieces show
        .setScale(0.1)
        .setAlpha(0.8);
      this.tweens.add({ targets: puddle, scale: 1, delay: i * 450, duration: 1300, ease: 'Quad.Out' });
    });
  }

  private removeProp(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    this.tweens.killTweensOf(view.image);
    view.image.destroy();
    view.shadow?.image.destroy();
    view.flame?.image.destroy();
    for (const light of view.lights) light.destroy();
    this.props.delete(id);
    this.minimap.refresh(view.prop.tx, view.prop.ty);
  }

  private createPuffs(texture: string, { speed, lifespan }: { speed: number; lifespan: number }): Emitter {
    return this.add
      .particles(0, 0, texture, {
        speed: { min: speed * 0.2, max: speed },
        lifespan: { min: lifespan * 0.5, max: lifespan },
        scale: { start: 1.25, end: 0.25 },
        alpha: { start: 0.9, end: 0.2 },
        emitting: false,
      })
      .setDepth(DEPTH.debris);
  }

  private showExplosion(x: number, y: number): void {
    if (!this.anims.exists('explosion')) {
      const frames = Array.from({ length: EXPLOSION_FRAMES }, (_, i) => ({ key: `explosion-${i}` }));
      this.anims.create({ key: 'explosion', frames, frameRate: 20 });
    }
    const blast = this.add.sprite(x, y, 'explosion-0').setDepth(DEPTH.explosion).play('explosion');
    blast.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => blast.destroy());
    const flash = this.add
      .image(x, y, 'light-pool')
      .setDepth(DEPTH.halo)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(2);
    this.flashes.add(flash);
    const onComplete = () => {
      this.flashes.delete(flash);
      flash.destroy();
    };
    this.tweens.add({ targets: flash, alpha: 0, duration: 350, onComplete });

    this.fire.explode(22, x, y);
    this.smoke.explode(16, x, y);
    this.shake(260, 0.012, true);

    if (this.sim.world.get(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE)) === Tile.Water) return;
    this.scorchMarks.push(this.add.image(x, y, 'scorch').setDepth(DEPTH.scorch));
    if (this.scorchMarks.length > MAX_SCORCH_MARKS) this.scorchMarks.shift()!.destroy();
  }

  /** Lands in front of whoever it came from, once the stream has had time to fall. */
  private addPuddle(x: number, y: number, facing: number): void {
    const sideways = Math.abs(Math.cos(facing)) > Math.abs(Math.sin(facing));
    const px = x + (sideways ? Math.sign(Math.cos(facing)) * 11 : 0);
    const py = y + (sideways ? 5 : Math.sin(facing) > 0 ? 7 : -3);
    this.vomit.explode(8, px, py);
    if (!this.sim.world.isDryLand(Math.floor(px / TILE_SIZE), Math.floor(py / TILE_SIZE))) return;

    const image = this.add
      .image(px, py, `puddle-${this.puddles.length % 3}`)
      .setDepth(DEPTH.puddle)
      .setScale(0.2);
    this.tweens.add({ targets: image, scale: 1, duration: 550, ease: 'Quad.Out' });
    this.puddles.push(image);
    if (this.puddles.length > MAX_PUDDLES) this.puddles.shift()!.destroy();
  }

  /** Mostly the way the chainsaw is cutting, with some landing on the ground. */
  private sprayBlood(x: number, y: number, angle: number, killed: boolean): void {
    const degrees = Phaser.Math.RadToDeg(angle);
    this.spray.setEmitterAngle({ min: degrees - 38, max: degrees + 38 });
    this.spray.explode(killed ? 26 : 9, x, y - 4);
    for (let i = killed ? 4 : 1; i > 0; i--) {
      const direction = angle + Phaser.Math.FloatBetween(-0.8, 0.8);
      const distance = Phaser.Math.FloatBetween(3, killed ? 24 : 16);
      const [px, py] = [x + Math.cos(direction) * distance, y + 4 + Math.sin(direction) * distance * 0.8];
      if (!this.sim.world.isDryLand(Math.floor(px / TILE_SIZE), Math.floor(py / TILE_SIZE))) continue;
      this.splats.push(
        this.add
          .image(Math.round(px), Math.round(py), `bloodSplat-${Phaser.Math.Between(0, 3)}`)
          .setDepth(DEPTH.puddle)
          .setFlipX(Math.random() < 0.5),
      );
      if (this.splats.length > MAX_SPLATS) this.splats.shift()!.destroy();
    }
  }

  private wobble(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    this.tweens.killTweensOf(view.image);
    view.image.setAngle(5);
    this.tweens.add({ targets: view.image, angle: 0, duration: 250, ease: 'Elastic.Out' });
  }

  /** Water moves in steps, by swapping each tile for the next drawing of itself. */
  private animateWater(time: number): void {
    const phase = Math.floor(time / WATER_STEP_MS) % WATER_PHASES;
    if (phase === this.waterPhase) return;
    this.waterPhase = phase;
    for (const [tx, ty] of this.waterTiles) this.refreshTile(tx, ty);
  }

  /** Faulty lamps stay lit most of the time, with spells of stuttering. Fridges are lit while open. TVs change picture. Campfires dance. */
  private animateLights(time: number): void {
    for (const { prop } of this.staleRoomLights) {
      const { tx, ty } = groundTile(prop);
      paintRoomLight(this, roomLightTexture(prop), this.sim.world, tx, ty, LIGHTS[prop.kind]!.room!);
    }
    this.staleRoomLights.clear();
    for (const view of this.props.values()) {
      const { prop, image, lights } = view;
      if (prop.kind === 'barrel') {
        for (const light of lights) light.setVisible(prop.on);
        if (prop.on) this.burnBarrel(view, time);
      }
      if (prop.kind === 'campfire' || (prop.kind === 'barrel' && prop.on)) {
        const step = Math.floor(time / FIRE_STEP_MS) + prop.id;
        if (prop.kind === 'campfire') image.setTexture(campfireTexture(step));
        for (const light of lights) light.setAlpha((0.8 + (hash(step, prop.id, 3) % 5) * 0.05) * (this.night ? 1 : DAY_FIRELIGHT));
      }
      if (!isSwitchable(prop.kind) && !isLamp(prop.kind)) continue;
      const stuttering = hash(Math.floor(time / 1300), prop.id, 1) % 5 < 2;
      const powered = !prop.flickers || !stuttering || hash(Math.floor(time / 70), prop.id, 2) % 2 === 0;
      const on = prop.on && powered;
      const texture =
        prop.kind === 'tv' && on ? tvTexture(Math.floor(time / TV_STEP_MS) + prop.id) : switchTexture(prop.kind, on, prop.facing);
      if (image.texture.key !== texture) image.setTexture(texture);
      for (const light of lights) light.setVisible(on);
    }
  }

  /** Lights on racks, reels of tape, screens and fans. */
  private animateMachines(time: number): void {
    for (const { prop, image, texture } of this.props.values()) {
      const stepMs = MACHINE_STEP_MS[prop.kind];
      if (!stepMs) continue;
      const frame = (Math.floor(time / stepMs + (prop.id % 7) / 7) + prop.id) % FARM_FRAMES;
      const key = `${texture.slice(0, -1)}${frame}`; // in place of the 0 it ends with
      if (image.texture.key !== key) image.setTexture(key);
    }
  }

  /** Shows the flame coming out of a barrel, starting it if need be. */
  private burnBarrel(view: PropView, time: number): void {
    const { image, prop } = view;
    view.flame ??= {
      image: this.add.image(image.x, image.y - 14, barrelFlameTexture(0, 0)).setOrigin(0.5, 1).setDepth(image.depth + 0.00001),
      litAt: time,
    };
    const size = time - view.flame.litAt < BARREL_FLARE_MS ? 0 : 1;
    view.flame.image.setTexture(barrelFlameTexture(size, Math.floor(time / FIRE_STEP_MS) + prop.id));
  }

  /** Bits flying off a tile, from a point within it. */
  private scatterTile(tile: Tile, count: number, x: number, y: number): void {
    const emitter = this.debris.get(tile === Tile.SteelDoor ? Tile.Door : tile);
    if (isClosedDoor(tile)) {
      const [tx, ty] = [Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE)];
      emitter?.setParticleTint(parseInt(doorColor(this.sim.world, tx, ty, this.sim.seed, tile).slice(1), 16));
    }
    emitter?.explode(count, x, y);
  }

  private createDebris(source: Tile | PropKind): Emitter {
    return this.add
      .particles(0, 0, debrisKey(source), {
        speed: { min: 20, max: 90 },
        lifespan: { min: 150, max: 450 },
        scale: { start: 1, end: 0.5 },
        emitting: false,
      })
      .setDepth(DEPTH.debris);
  }

  private setUpCamera(): void {
    const camera = this.cameras.main;
    const { width, height } = this.sim.world;
    // Whole-number zoom keeps every art pixel the same size on screen.
    const fitZoom = () => camera.setZoom(Math.max(1, Math.round(this.scale.height / PIXELS_TALL)));
    fitZoom();
    this.scale.on(Phaser.Scale.Events.RESIZE, fitZoom);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, fitZoom));
    camera.setBounds(0, 0, width * TILE_SIZE, height * TILE_SIZE);
    camera.startFollow(this.players.get(this.me.id)!.body, true, 0.15, 0.15);
  }

  /** Puts the seed in the HUD and the URL, so that a map can be reloaded or shared. */
  private showSeed(seed: number): void {
    document.getElementById('seed')!.textContent = String(seed);
    const url = new URL(location.href);
    url.searchParams.set('seed', String(seed));
    history.replaceState(null, '', url);
  }
}

/** Creates views for new things and destroys the views of things that have gone. */
function syncViews<T extends { id: number }, V extends { destroy(): void }>(
  views: Map<number, V>,
  things: T[],
  create: (thing: T) => V,
): void {
  const ids = new Set(things.map((thing) => thing.id));
  for (const thing of things) if (!views.has(thing.id)) views.set(thing.id, create(thing));
  for (const [id, view] of views) {
    if (ids.has(id)) continue;
    view.destroy();
    views.delete(id);
  }
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}
