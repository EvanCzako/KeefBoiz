import Phaser from 'phaser';
import { isFurniture, type Prop } from '../sim/props';
import { Tile, TILE_SIZE, type World } from '../sim/world';
import type { Glow } from './Darkness';
import { hash } from './tileset';
import { fallingColors } from './treeArt';

// Small things drifting about, only for atmosphere: fireflies, dust, falling leaves,
// embers and smoke, glints on water, and grass kicked up underfoot. They only
// appear in or near the view.

const MAX_MOTES = 220;
const MARGIN = 24; // px around the view

// How many appear per second
const FIREFLIES = 14; // tries, in grass only
const DUST = 5;
const GLINTS = 14; // tries, on water only
const LEAVES_PER_TREE = 0.45;
const EMBERS_PER_FIRE = 6;
const NOTES_PER_RADIO = 1.1;
const SMOKE_PER_FIRE = 2.5;
const REFLECTIONS_PER_LIGHT = 22; // tries, on water only

const MAX_FIREFLIES = 18;
const FIREFLY_GLOW = { color: 0xb4dc58, scale: 0.26 };
const REFLECTION_REACH = { x: 70, y: 50 }; // px

interface Mote {
  image: Phaser.GameObjects.Image;
  x: number;
  y: number;
  vx: number; // px/s
  vy: number;
  age: number; // seconds
  life: number;
  alpha: number; // at its brightest
  phase: number;
  gravity: number;
  /** How far it swings from side to side, px. */
  sway: number;
  /** Where falling things come to rest. */
  groundY: number;
  firefly: boolean;
}

/** What's on screen for a prop, as far as this needs to know. */
interface Source {
  prop: Prop;
  image: Phaser.GameObjects.Image;
  lights: Phaser.GameObjects.Image[];
}

const between = Phaser.Math.FloatBetween;
const pick = <T>(options: readonly T[]) => options[Math.floor(Math.random() * options.length)];

export class Ambience {
  private motes: Mote[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: World,
    private readonly seed: number,
    private readonly night: boolean,
    /** `bright` is above the darkness, `air` is below it, and `water` is on the ground. */
    private readonly depth: { bright: number; air: number; water: number },
  ) {}

  update(deltaMs: number, sources: Iterable<Source>): void {
    const delta = Math.min(deltaMs, 100) / 1000;
    this.motes = this.motes.filter((mote) => this.move(mote, delta));

    const { worldView } = this.scene.cameras.main;
    if (worldView.width === 0) return; // nothing has been drawn yet
    const view = Phaser.Geom.Rectangle.Inflate(Phaser.Geom.Rectangle.Clone(worldView), MARGIN, MARGIN);
    /** Runs something a number of times a second, on average. */
    const often = (perSecond: number, run: () => void) => {
      for (let due = perSecond * delta; due > 0; due--) if (Math.random() < due) run();
    };
    const anywhere = () => ({ x: between(view.left, view.right), y: between(view.top, view.bottom) });

    if (this.night) often(FIREFLIES, () => this.addFirefly(anywhere()));
    often(DUST, () => this.addDust(anywhere()));
    often(GLINTS, () => this.addGlint(anywhere(), 0xd8f4ff, this.night ? 0.35 : 0.8));

    for (const { prop, image, lights } of sources) {
      if (!view.contains(image.x, image.y)) continue;
      if (prop.kind === 'tree') {
        const colors = fallingColors(hash(prop.tx, prop.ty, this.seed));
        if (colors) often(LEAVES_PER_TREE, () => this.dropLeaf(image, pick(colors)));
      } else if (prop.kind === 'campfire') {
        often(EMBERS_PER_FIRE, () => this.addEmber(image));
        often(SMOKE_PER_FIRE, () => this.addSmoke(image));
      }
      if (prop.kind === 'outhouse' && prop.on) often(SMOKE_PER_FIRE, () => this.addSmoke({ x: image.x, y: image.y + 4 }, 0x9dbb54));
      if (prop.kind === 'radio' && prop.on) often(NOTES_PER_RADIO, () => this.addNote(image));
      if (prop.kind === 'barrel' && prop.on) {
        const cap = { x: image.x, y: image.y - 10 };
        often(EMBERS_PER_FIRE, () => this.addEmber(cap));
        often(SMOKE_PER_FIRE, () => this.addSmoke(cap));
      }
      if (this.night && !isFurniture(prop.kind) && prop.kind !== 'mushroom' && lights[0]?.visible) {
        // Light catching the ripples nearby
        often(REFLECTIONS_PER_LIGHT, () => {
          const x = image.x + between(-1, 1) * REFLECTION_REACH.x;
          this.addGlint({ x, y: image.y + between(-1, 1) * REFLECTION_REACH.y }, 0xffc878, 0.9);
        });
      }
    }
  }

  /** Fireflies light up what's around them. */
  *glows(): Iterable<Glow> {
    for (const { firefly, image } of this.motes) {
      if (firefly) yield { x: image.x, y: image.y, alpha: image.alpha * 0.7, ...FIREFLY_GLOW };
    }
  }

  /** Bits of grass or leaf flying up from someone's feet. */
  rustle(x: number, y: number, count: number, colors: readonly number[]): void {
    for (let i = 0; i < count; i++) {
      this.add({
        x: x + between(-5, 5),
        y: y - between(0, 3),
        vx: between(-16, 16),
        vy: between(-42, -22),
        gravity: 150,
        life: between(0.3, 0.5),
        color: pick(colors),
        width: 1,
        height: 2,
      });
    }
  }

  private tileAt({ x, y }: { x: number; y: number }): Tile {
    return this.world.get(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE));
  }

  private addFirefly(at: { x: number; y: number }): void {
    if (this.tileAt(at) !== Tile.Grass) return;
    if (this.motes.filter((mote) => mote.firefly).length >= MAX_FIREFLIES) return;
    this.add({
      ...at,
      vx: between(-5, 5),
      vy: between(-4, 3),
      sway: between(4, 9),
      life: between(5, 10),
      color: 0xdcf58a,
      width: 2,
      height: 2,
      depth: this.depth.bright,
      firefly: true,
    });
  }

  private addDust(at: { x: number; y: number }): void {
    const tile = this.tileAt(at);
    if (tile !== Tile.Floor && tile !== Tile.Path && tile !== Tile.Sidewalk) return;
    const color = this.night ? 0xb4b4d8 : 0xfff0cc;
    this.add({ ...at, vx: between(2, 6), vy: between(-4, 1), sway: 3, life: between(4, 7), alpha: 0.5, color });
  }

  private addGlint(at: { x: number; y: number }, color: number, alpha: number): void {
    // The bank and foam cover the edges, so stay clear of them.
    for (const dx of [-4, 4]) for (const dy of [-5, 2]) if (this.tileAt({ x: at.x + dx, y: at.y + dy }) !== Tile.Water) return;
    const width = Math.random() < 0.5 ? 2 : 4;
    const mote = this.add({ ...at, life: between(0.35, 0.8), alpha, color, width, depth: this.depth.water });
    mote?.image.setBlendMode(Phaser.BlendModes.ADD);
  }

  private dropLeaf(tree: Phaser.GameObjects.Image, color: number): void {
    const y = tree.y - between(18, 34);
    this.add({
      x: tree.x + between(-12, 12),
      y,
      vx: between(2, 9),
      vy: between(9, 15),
      sway: between(2, 5),
      groundY: tree.y + between(-3, 10),
      life: between(4.5, 6),
      color,
      width: 2,
    });
  }

  private addEmber(fire: { x: number; y: number }): void {
    this.add({
      x: fire.x + between(-3, 3),
      y: fire.y - between(6, 12),
      vx: between(-4, 6),
      vy: between(-30, -16),
      sway: 2,
      life: between(0.7, 1.7),
      color: pick([0xffd76a, 0xff9a3c, 0xe2542f]),
      depth: this.depth.bright,
    });
  }

  private addNote(radio: { x: number; y: number }): void {
    this.add({
      x: radio.x + between(-6, 2),
      y: radio.y - 20,
      vx: between(-3, 5),
      vy: between(-13, -8),
      sway: 4,
      life: between(1.4, 2.2),
      alpha: 0.9,
      color: pick([0xffe08a, 0xa9dcea, 0xf3b6d2]),
      depth: this.depth.bright,
      texture: pick(['note-0', 'note-1']),
    });
  }

  private addSmoke(fire: { x: number; y: number }, color = 0xb0a8b4): void {
    const size = pick([2, 3]);
    this.add({
      x: fire.x + between(-2, 2),
      y: fire.y - 15,
      vx: between(1, 5),
      vy: between(-13, -8),
      sway: 2,
      life: between(1.6, 2.8),
      alpha: 0.3,
      color,
      width: size,
      height: size,
    });
  }

  private add(options: {
    x: number;
    y: number;
    life: number;
    color: number;
    vx?: number;
    vy?: number;
    gravity?: number;
    sway?: number;
    groundY?: number;
    alpha?: number;
    width?: number;
    height?: number;
    depth?: number;
    firefly?: boolean;
    texture?: string; // a single pixel if not given
  }): Mote | null {
    if (this.motes.length >= MAX_MOTES) return null;
    const { x, y, life, color, vx = 0, vy = 0, gravity = 0, sway = 0, groundY = Infinity } = options;
    const { alpha = 1, width = 1, height = 1, depth = this.depth.air, firefly = false, texture = 'mote' } = options;
    const image = this.scene.add.image(x, y, texture).setOrigin(0).setScale(width, height).setTint(color).setDepth(depth).setAlpha(0);
    const mote = { image, x, y, vx, vy, gravity, sway, groundY, life, alpha, firefly, age: 0, phase: between(0, Math.PI * 2) };
    this.motes.push(mote);
    return mote;
  }

  /** Returns whether it's still around. */
  private move(mote: Mote, delta: number): boolean {
    const { image, life, phase } = mote;
    mote.age += delta;
    if (mote.age >= life) {
      image.destroy();
      return false;
    }
    if (mote.y < mote.groundY) {
      mote.vy += mote.gravity * delta;
      mote.x += (mote.vx + Math.cos(mote.age * 2 + phase) * mote.sway * 2) * delta;
      mote.y += mote.vy * delta;
    }
    // Fades in quickly and out slowly.
    const shown = mote.age / life;
    let alpha = mote.alpha * Math.min(1, shown * 8, (1 - shown) * 3);
    if (mote.firefly) alpha *= Math.max(0.08, Math.sin(mote.age * 2.4 + phase)); // blinking
    // On whole pixels, like everything else.
    image.setPosition(Math.round(mote.x), Math.round(mote.y)).setAlpha(alpha);
    return true;
  }
}
