import Phaser from 'phaser';
import type { Session } from '../net/sessions';
import { TICK_RATE, type Player, type PlayerInput, type SimEvent, type Simulation } from '../sim/simulation';
import { isLamp, PROP_TYPES, type Prop, type PropKind } from '../sim/props';
import { WEAPONS } from '../sim/weapons';
import { Tile, TILE_SIZE } from '../sim/world';
import { rubbleTexture } from './rubbleArt';
import { campfireTexture, lampTexture, propTexture } from './propArt';
import { GasView } from './GasView';
import { GrenadeView } from './GrenadeView';
import { NpcView } from './NpcView';
import { PlayerView } from './PlayerView';
import { createTextures, debrisKey, PROP_KINDS } from './textures';
import { EXPLOSION_FRAMES, HELD_WEAPONS } from './weaponArt';
import { blendFrame, BLENDING_ROCKS, hash, tileFrame, WALL_TILES, WATER_PHASES } from './tileset';

const WATER_STEP_MS = 420;
const TICK_MS = 1000 / TICK_RATE;
const MAX_FRAME_MS = 100; // after a stall, slow down rather than run a burst of ticks
const SCREEN_SHAKE = 0.2; // scales every shake; 0 turns it off
const MUZZLE_BLEND_TICKS = 8; // how long a shot takes to drift from the barrel onto its true path
const MAX_SCORCH_MARKS = 40;
const HIDDEN_BY_TREE_ALPHA = 0.4; // so that you can see yourself behind one
const MAX_PUDDLES = 60;
const PIXELS_TALL = 260; // roughly how much of the world is visible vertically

const DEPTH = { scorch: 0.5, rubble: 0.55, puddle: 0.6, light: 1, body: 2, bullet: 9, entity: 10, debris: 11, gas: 11.5, halo: 12, explosion: 13, prompt: 14 };
/** Things standing lower on the screen are in front. */
const entityDepth = (feetY: number) => DEPTH.entity + feetY / 10000;

/** How far lights are above a prop's feet, and how wide a pool they cast. */
const LIGHTS: Partial<Record<PropKind, { height: number; poolScale: number }>> = {
  lamp: { height: 33, poolScale: 1 },
  floorLamp: { height: 20, poolScale: 0.75 },
  campfire: { height: 8, poolScale: 1 },
};

/** What's on screen for one prop. Only lamps and campfires have lights. */
interface PropView {
  prop: Prop;
  image: Phaser.GameObjects.Image;
  lights: Phaser.GameObjects.Image[];
}

interface BulletView {
  image: Phaser.GameObjects.Image;
  firedAt: number; // tick
  offsetX: number;
  offsetY: number;
  trail: number; // ms since the last puff of smoke, for rockets
}

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'E' | 'Q', Phaser.Input.Keyboard.Key>;

export interface GameSceneData {
  session: Session;
  onNewMapKey: () => void;
}

/** Draws a Simulation and feeds it local input. Game rules belong in src/sim. */
export class GameScene extends Phaser.Scene {
  sim!: Simulation;
  me!: Player;
  private session!: Session;
  private layer!: Phaser.Tilemaps.TilemapLayer;
  /** One for each of BLENDING_ROCKS, on top of `layer`. */
  private blendLayers!: Phaser.Tilemaps.TilemapLayer[];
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

  constructor() {
    super('game');
  }

  create({ session, onNewMapKey }: GameSceneData): void {
    createTextures(this);

    this.session = session;
    this.sim = session.sim;
    this.me = session.me;
    this.accumulator = 0;
    this.bullets = new Map();
    this.showSeed(this.sim.seed);

    this.createMap();
    this.debris = new Map([...WALL_TILES, ...PROP_KINDS].map((source) => [source, this.createDebris(source)]));
    this.props = new Map([...this.sim.world.props].map((prop) => [prop.id, this.createProp(prop)]));
    this.smoke = this.createPuffs('smoke', { speed: 28, lifespan: 700 });
    this.fire = this.createPuffs('fire', { speed: 130, lifespan: 380 });
    this.scorchMarks = [];
    this.blood = this.createPuffs('blood', { speed: 60, lifespan: 420 });
    this.gasPuffs = this.createPuffs('gasPuff', { speed: 90, lifespan: 700 });
    this.fishBits = this.createPuffs('fishBit', { speed: 110, lifespan: 500 });
    this.vomit = this.createPuffs('vomitDrop', { speed: 35, lifespan: 350 });
    this.grenades = new Map();
    this.gasClouds = new Map();
    this.puddles = [];
    this.npcs = new Map(
      this.sim.npcs.map((npc) => [npc.id, new NpcView(this, npc, hash(npc.id, 0, this.sim.seed), DEPTH.halo)]),
    );
    this.droplets = this.createPuffs('droplet', { speed: 55, lifespan: 380 });
    this.players = new Map();
    this.syncPlayers();
    this.prompt = this.add.image(0, 0, 'prompt').setDepth(DEPTH.prompt).setVisible(false);

    this.setUpCamera();

    const keyboard = this.input.keyboard!;
    this.keys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,E,Q') as Keys;
    // Remembered until the next tick, so that quick taps between ticks aren't lost.
    this.pressed = { interact: false, switchWeapon: false };
    this.keys.E.on('down', () => (this.pressed.interact = true));
    this.keys.Q.on('down', () => (this.pressed.switchWeapon = true));
    keyboard.on('keydown-R', onNewMapKey);
  }

  override update(time: number, delta: number): void {
    this.accumulator += Math.min(delta, MAX_FRAME_MS);
    const input = this.readInput();
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      for (const player of this.players.values()) player.beforeTick();
      for (const npc of this.npcs.values()) npc.beforeTick();
      Object.assign(input, this.pressed);
      this.pressed = { interact: false, switchWeapon: false };
      for (const event of this.session.advance(input)) this.handleEvent(event);
    }
    this.drawEntities(this.accumulator / TICK_MS, delta);
    this.animateLights(time);
    this.animateWater(time);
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
      fire: pointer.isDown,
      // Set per tick in update()
      interact: false,
      switchWeapon: false,
    };
  }

  private handleEvent(event: SimEvent): void {
    switch (event.type) {
      case 'shot':
        if (WEAPONS[event.weapon].explosive) {
          const muzzle = this.players.get(event.playerId)?.muzzle ?? event;
          this.smoke.explode(5, muzzle.x, muzzle.y);
          this.shake(80, 0.003);
        } else if (!WEAPONS[event.weapon].thrown) {
          this.shake(40, 0.0008);
        }
        break;
      case 'gasReleased':
        this.gasPuffs.explode(26, event.x, event.y);
        this.fishBits.explode(9, event.x, event.y);
        this.shake(120, 0.003);
        break;
      case 'vomited':
        this.addPuddle(event.x, event.y, event.facing);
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
      case 'explosion':
        this.showExplosion(event.x, event.y);
        break;
      case 'bulletHit':
        this.debris.get(event.tile)?.explode(3, event.x, event.y);
        break;
      case 'tileDamaged':
        this.refreshTile(event.tx, event.ty);
        break;
      case 'tileDestroyed':
        this.refreshAround(event.tx, event.ty);
        this.debris
          .get(event.tile)
          ?.explode(14, (event.tx + 0.5) * TILE_SIZE, (event.ty + 0.5) * TILE_SIZE);
        this.shake(90, 0.003);
        break;
      case 'propDamaged':
        this.debris.get(event.kind)?.explode(4, event.x, event.y);
        this.wobble(event.id);
        break;
      case 'propDestroyed':
        this.debris.get(event.kind)?.explode(16, event.x, event.y);
        this.leaveRubble(event.id);
        this.removeProp(event.id);
        this.shake(60, 0.0015);
        break;
      case 'doorToggled':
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
      view.update(alpha, seat ? this.sim.chairOf(seat)?.facing : undefined, isWading, delta, entityDepth);
    }

    this.fadeTrees(delta);
    for (const npc of this.npcs.values()) npc.update(alpha, delta, entityDepth);

    syncViews(this.grenades, this.sim.grenades, (grenade) => new GrenadeView(this, grenade, DEPTH.body));
    for (const grenade of this.grenades.values()) grenade.update(alpha, entityDepth);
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
        this.bullets.set(bullet.id, view);
      }
      const blend = Math.max(0, 1 - (this.sim.tick - view.firedAt) / MUZZLE_BLEND_TICKS);
      view.image.setPosition(bulletX + view.offsetX * blend, bulletY + view.offsetY * blend);
      if (WEAPONS[bullet.weapon].explosive) {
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
      this.bullets.delete(id);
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
    syncViews(this.players, players, (player) => new PlayerView(this, player, players.indexOf(player), this.droplets));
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
    } else if (target?.type === 'chair') {
      const { tx, ty } = target.prop;
      this.prompt.setPosition((tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE - 18);
    } else if (target?.type === 'lamp') {
      const { kind, tx, ty } = target.prop;
      const height = LIGHTS[kind]!.height + 11; // above the lantern
      this.prompt.setPosition((tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE - height);
    }
  }

  private createMap(): void {
    const { width, height } = this.sim.world;
    const map = this.make.tilemap({ tileWidth: TILE_SIZE, tileHeight: TILE_SIZE, width, height });
    const tileset = map.addTilesetImage('tiles', 'tiles', TILE_SIZE, TILE_SIZE)!;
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

  private refreshTile(tx: number, ty: number): void {
    if (!this.sim.world.inBounds(tx, ty)) return;
    this.layer.putTileAt(tileFrame(this.sim.world, tx, ty, this.sim.seed, this.waterPhase), tx, ty);
    BLENDING_ROCKS.forEach((rock, i) => {
      this.blendLayers[i].putTileAt(blendFrame(this.sim.world, tx, ty, this.sim.seed, rock), tx, ty);
    });
  }

  /** For when a tile opens up: its neighbours' edges and shadows change too. */
  private refreshAround(tx: number, ty: number): void {
    this.refreshTile(tx, ty);
    this.refreshTile(tx, ty - 1);
    this.refreshTile(tx + 1, ty);
    this.refreshTile(tx, ty + 1);
    this.refreshTile(tx - 1, ty);
  }

  private createProp(prop: Prop): PropView {
    const x = (prop.tx + 0.5) * TILE_SIZE;
    const feetY = (prop.ty + 0.5) * TILE_SIZE + PROP_TYPES[prop.kind].halfHeight;
    const image = this.add
      .image(x, feetY, propTexture(prop, hash(prop.tx, prop.ty, this.sim.seed)))
      .setOrigin(0.5, 1)
      .setDepth(entityDepth(feetY));
    const light = LIGHTS[prop.kind];
    if (!light) return { prop, image, lights: [] };

    const lights = [
      this.add.image(x, feetY, 'light-pool').setDepth(DEPTH.light).setScale(light.poolScale),
      this.add.image(x, feetY - light.height, 'light-halo').setDepth(DEPTH.halo),
    ];
    for (const image of lights) image.setBlendMode(Phaser.BlendModes.ADD);
    return { prop, image, lights };
  }

  /** There's at most one per prop on the map, so these can stay for good. */
  private leaveRubble(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    const { kind, tx, ty } = view.prop;
    this.add
      .image((tx + 0.5) * TILE_SIZE, (ty + 0.5) * TILE_SIZE, rubbleTexture(kind, hash(tx, ty, this.sim.seed)))
      .setDepth(DEPTH.rubble);
  }

  private removeProp(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    this.tweens.killTweensOf(view.image);
    view.image.destroy();
    for (const light of view.lights) light.destroy();
    this.props.delete(id);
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
    this.tweens.add({ targets: flash, alpha: 0, duration: 350, onComplete: () => flash.destroy() });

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

  /** Faulty lamps stay lit most of the time, with spells of stuttering. Campfires dance. */
  private animateLights(time: number): void {
    for (const { prop, image, lights } of this.props.values()) {
      if (prop.kind === 'campfire') {
        const step = Math.floor(time / 110) + prop.id;
        image.setTexture(campfireTexture(step));
        for (const light of lights) light.setAlpha(0.8 + (hash(step, prop.id, 3) % 5) * 0.05);
      }
      if (!isLamp(prop.kind)) continue;
      const stuttering = hash(Math.floor(time / 1300), prop.id, 1) % 5 < 2;
      const powered = !prop.flickers || !stuttering || hash(Math.floor(time / 70), prop.id, 2) % 2 === 0;
      const on = prop.on && powered;
      const texture = lampTexture(prop.kind, on);
      if (image.texture.key !== texture) image.setTexture(texture);
      for (const light of lights) light.setVisible(on);
    }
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
