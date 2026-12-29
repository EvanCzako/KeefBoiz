import Phaser from 'phaser';
import { Simulation, TICK_RATE, type Player, type PlayerInput, type SimEvent } from '../sim/simulation';
import { PROP_TYPES, type Prop, type PropKind } from '../sim/props';
import { TILE_SIZE, type Tile } from '../sim/world';
import { LAMP_OFF, LAMP_ON, propTexture } from './propArt';
import { createTextures, debrisKey, PROP_KINDS } from './textures';
import { hash, tileFrame, WALL_TILES } from './tileset';

const TICK_MS = 1000 / TICK_RATE;
const MAX_FRAME_MS = 100; // after a stall, slow down rather than run a burst of ticks
const SCREEN_SHAKE = 0.4; // scales every shake; 0 turns it off
const PIXELS_TALL = 260; // roughly how much of the world is visible vertically

const DEPTH = { light: 1, bullet: 9, entity: 10, debris: 11, halo: 12, prompt: 13 };
/** Things standing lower on the screen are in front. */
const entityDepth = (feetY: number) => DEPTH.entity + feetY / 10000;

/** What's on screen for one prop. Only lamps have lights. */
interface PropView {
  prop: Prop;
  image: Phaser.GameObjects.Image;
  lights: Phaser.GameObjects.Image[];
}

type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;
type Keys = Record<'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'E', Phaser.Input.Keyboard.Key>;

/** Draws a Simulation and feeds it local input. Game rules belong in src/sim. */
export class GameScene extends Phaser.Scene {
  sim!: Simulation;
  private me!: Player;
  private layer!: Phaser.Tilemaps.TilemapLayer;
  private body!: Phaser.GameObjects.Image;
  private gun!: Phaser.GameObjects.Image;
  private bullets!: Map<number, Phaser.GameObjects.Image>;
  private debris!: Map<Tile | PropKind, Emitter>;
  private props!: Map<number, PropView>;
  private keys!: Keys;
  private prompt!: Phaser.GameObjects.Image;
  private interactPressed = false;
  private accumulator = 0;
  private previous = { x: 0, y: 0 };

  constructor() {
    super('game');
  }

  create(data: { seed: number }): void {
    createTextures(this);

    this.sim = new Simulation(data.seed);
    this.me = this.sim.addPlayer();
    this.previous = { x: this.me.x, y: this.me.y };
    this.accumulator = 0;
    this.bullets = new Map();
    this.showSeed(data.seed);

    this.createMap();
    this.debris = new Map([...WALL_TILES, ...PROP_KINDS].map((source) => [source, this.createDebris(source)]));
    this.props = new Map([...this.sim.world.props].map((prop) => [prop.id, this.createProp(prop)]));
    this.body = this.add.image(this.me.x, this.me.y, 'player');
    this.gun = this.add.image(this.me.x, this.me.y, 'gun');
    this.prompt = this.add.image(0, 0, 'prompt').setDepth(DEPTH.prompt).setVisible(false);

    this.setUpCamera();

    const keyboard = this.input.keyboard!;
    this.keys = keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,E') as Keys;
    // Remembered until the next tick, so that quick taps between ticks aren't lost.
    this.interactPressed = false;
    this.keys.E.on('down', () => (this.interactPressed = true));
    keyboard.once('keydown-R', () => this.scene.restart({ seed: randomSeed() }));
  }

  override update(time: number, delta: number): void {
    this.accumulator += Math.min(delta, MAX_FRAME_MS);
    const input = this.readInput();
    while (this.accumulator >= TICK_MS) {
      this.accumulator -= TICK_MS;
      this.previous = { x: this.me.x, y: this.me.y };
      input.interact = this.interactPressed;
      this.interactPressed = false;
      for (const event of this.sim.step(new Map([[this.me.id, input]]))) this.handleEvent(event);
    }
    this.drawEntities(this.accumulator / TICK_MS);
    this.flickerLamps(time);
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
      interact: false, // set per tick in update()
    };
  }

  private handleEvent(event: SimEvent): void {
    switch (event.type) {
      case 'shot':
        this.shake(40, 0.0008);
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
        this.removeProp(event.id);
        this.shake(60, 0.0015);
        break;
      case 'doorToggled':
        this.refreshAround(event.tx, event.ty);
        break;
    }
  }

  private shake(durationMs: number, intensity: number): void {
    this.cameras.main.shake(durationMs, intensity * SCREEN_SHAKE);
  }

  /** `alpha` is how far we are between the last tick and the next one. */
  private drawEntities(alpha: number): void {
    const x = Phaser.Math.Linear(this.previous.x, this.me.x, alpha);
    const y = Phaser.Math.Linear(this.previous.y, this.me.y, alpha);
    const facingLeft = Math.abs(this.me.aim) > Math.PI / 2;
    this.body.setPosition(x, y - 5).setFlipX(facingLeft); // feet at the bottom of the collision box
    this.body.setDepth(entityDepth(y + 5));
    this.gun.setDepth(entityDepth(y + 5.1));
    // The barrel is above the middle of the gun's image, or below it once flipped.
    this.gun
      .setPosition(x, y)
      .setRotation(this.me.aim)
      .setFlipY(facingLeft)
      .setOrigin(0.15, facingLeft ? 0.7 : 0.3);

    const door = this.sim.doorInReach(this.me);
    this.prompt.setVisible(door !== null);
    if (door) {
      // Above the door, or below it if that's where the player isn't.
      const doorY = (door.ty + 0.5) * TILE_SIZE;
      const offset = this.me.y < doorY - TILE_SIZE / 2 ? 15 : -15;
      this.prompt.setPosition((door.tx + 0.5) * TILE_SIZE, doorY + offset);
    }

    const alive = new Set<number>();
    for (const bullet of this.sim.bullets) {
      alive.add(bullet.id);
      let image = this.bullets.get(bullet.id);
      if (!image) {
        image = this.add.image(0, 0, 'bullet').setDepth(DEPTH.bullet).setRotation(Math.atan2(bullet.vy, bullet.vx));
        this.bullets.set(bullet.id, image);
      }
      const behind = (1 - alpha) / TICK_RATE;
      image.setPosition(bullet.x - bullet.vx * behind, bullet.y - bullet.vy * behind);
    }
    for (const [id, image] of this.bullets) {
      if (alive.has(id)) continue;
      image.destroy();
      this.bullets.delete(id);
    }
  }

  private createMap(): void {
    const { width, height } = this.sim.world;
    const map = this.make.tilemap({ tileWidth: TILE_SIZE, tileHeight: TILE_SIZE, width, height });
    const tileset = map.addTilesetImage('tiles', 'tiles', TILE_SIZE, TILE_SIZE)!;
    this.layer = map.createBlankLayer('world', tileset) as Phaser.Tilemaps.TilemapLayer;
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) this.refreshTile(tx, ty);
    }
  }

  private refreshTile(tx: number, ty: number): void {
    if (!this.sim.world.inBounds(tx, ty)) return;
    this.layer.putTileAt(tileFrame(this.sim.world, tx, ty, this.sim.seed), tx, ty);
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
      .image(x, feetY, propTexture(prop.kind, hash(prop.tx, prop.ty, this.sim.seed)))
      .setOrigin(0.5, 1)
      .setDepth(entityDepth(feetY));
    if (prop.kind !== 'lamp') return { prop, image, lights: [] };

    const lights = [
      this.add.image(x, feetY, 'light-pool').setDepth(DEPTH.light),
      this.add.image(x, feetY - 33, 'light-halo').setDepth(DEPTH.halo), // around the lantern
    ];
    for (const light of lights) light.setBlendMode(Phaser.BlendModes.ADD);
    return { prop, image, lights };
  }

  private removeProp(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    this.tweens.killTweensOf(view.image);
    view.image.destroy();
    for (const light of view.lights) light.destroy();
    this.props.delete(id);
  }

  private wobble(id: number): void {
    const view = this.props.get(id);
    if (!view) return;
    this.tweens.killTweensOf(view.image);
    view.image.setAngle(5);
    this.tweens.add({ targets: view.image, angle: 0, duration: 250, ease: 'Elastic.Out' });
  }

  /** Faulty lamps stay lit most of the time, with spells of stuttering. */
  private flickerLamps(time: number): void {
    for (const { prop, image, lights } of this.props.values()) {
      if (!prop.flickers) continue;
      const stuttering = hash(Math.floor(time / 1300), prop.id, 1) % 5 < 2;
      const on = !stuttering || hash(Math.floor(time / 70), prop.id, 2) % 2 === 0;
      image.setTexture(on ? LAMP_ON : LAMP_OFF);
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
    camera.startFollow(this.body, true, 0.15, 0.15);
  }

  /** Puts the seed in the HUD and the URL, so that a map can be reloaded or shared. */
  private showSeed(seed: number): void {
    document.getElementById('seed')!.textContent = String(seed);
    const url = new URL(location.href);
    url.searchParams.set('seed', String(seed));
    history.replaceState(null, '', url);
  }
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}
