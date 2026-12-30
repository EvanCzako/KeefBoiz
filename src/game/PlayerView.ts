import Phaser from 'phaser';
import type { Player } from '../sim/simulation';
import { CharacterView, FEET_OFFSET, type Facing } from './CharacterView';
import { playerSheet, RIPPLE_FRAMES } from './textures';
import { HELD_WEAPONS } from './weaponArt';

const WALK_FRAME_MS = 105;
const WADE_FRAME_MS = 210;
const WATER_DEPTH = 3; // px of leg under water
const JUMP_IN_MS = 280;
const JUMP_OUT_MS = 220; // quicker, since they're back to full speed
const JUMP_HEIGHT = 6;
const RIPPLE_FRAME_MS = 260;
const WAKE_MS = 240; // between splashes while wading along

interface Grip {
  /** Where the gun hand is relative to the player's position. */
  handX: number;
  handY: number;
  /** Whether the gun is turned over, which puts the barrel on the other side of the hand. */
  flipGun: boolean;
}

const GRIPS: Record<Facing, Grip> = {
  right: { handX: 3, handY: 0, flipGun: false },
  down: { handX: -6, handY: 0, flipGun: false },
  left: { handX: -3, handY: 0, flipGun: true },
  up: { handX: 6, handY: -1, flipGun: true },
};

/** Draws one player, facing where they aim, with the weapon in their hand. */
export class PlayerView extends CharacterView {
  /** Where shots appear to come from. */
  readonly muzzle = { x: 0, y: 0 };
  private readonly gun: Phaser.GameObjects.Image;
  private leftHandedUp = false;
  private readonly ripple: Phaser.GameObjects.Image;
  private submerged = 0; // 0 on land to 1 standing in water
  private wakeMs = 0;
  private previous: { x: number; y: number };

  constructor(
    scene: Phaser.Scene,
    readonly player: Player,
    look: number,
    private readonly droplets: Phaser.GameObjects.Particles.ParticleEmitter,
  ) {
    super(scene, playerSheet(look), player.x, player.y);
    this.previous = { x: player.x, y: player.y };
    this.ripple = scene.add.image(player.x, player.y, 'ripple-0').setVisible(false);
    this.gun = scene.add.image(player.x, player.y, HELD_WEAPONS[player.weapon].key);
  }

  /** Call before each simulation tick, so that movement can be smoothed between ticks. */
  beforeTick(): void {
    this.previous = { x: this.player.x, y: this.player.y };
  }

  update(
    alpha: number,
    isWading: (x: number, y: number) => boolean,
    deltaMs: number,
    depthAt: (feetY: number) => number,
  ): void {
    const { player, previous } = this;
    const { aim, weapon, sickness } = player;
    const x = Phaser.Math.Linear(previous.x, player.x, alpha);
    const y = Phaser.Math.Linear(previous.y, player.y, alpha);
    const velocity = { x: player.x - previous.x, y: player.y - previous.y };
    const wading = isWading(x, y);
    this.animate({ x, y, facing: aim, velocity, sickness, walkFrameMs: wading ? WADE_FRAME_MS : WALK_FRAME_MS, deltaMs, depthAt });

    const moving = velocity.x !== 0 || velocity.y !== 0;
    const sink = this.wade(x, y + FEET_OFFSET, wading, moving, deltaMs, depthAt);
    this.body.y += sink;

    const { handY } = GRIPS[this.facing];
    let { handX, flipGun } = GRIPS[this.facing];
    const { key, width, height, hand, muzzle, bulky } = HELD_WEAPONS[weapon];
    if (bulky && this.facing === 'down') flipGun = !flipGun; // moves it to the outside of the hand

    // From behind, hold the gun on whichever side it points, or the head would hide it.
    if (Math.abs(Math.cos(aim)) > 0.12) this.leftHandedUp = Math.cos(aim) < 0;
    if (this.facing === 'up' && this.leftHandedUp) {
      handX = -handX;
      flipGun = !flipGun;
      this.body.setFlipX(true);
    }

    const gunX = x + handX;
    const gunY = y + handY + this.bob + sink;
    this.gun
      .setTexture(key)
      .setPosition(gunX, gunY)
      .setOrigin(hand.x / width, flipGun ? 1 - hand.y / height : hand.y / height)
      .setFlipY(flipGun)
      .setRotation(aim)
      // Facing away, the gun is on the far side of the body.
      .setDepth(depthAt(y + FEET_OFFSET + (this.facing === 'up' ? -0.1 : 0.1)));

    const along = muzzle.x - hand.x;
    const across = (muzzle.y - hand.y) * (flipGun ? -1 : 1);
    this.muzzle.x = gunX + Math.cos(aim) * along - Math.sin(aim) * across;
    this.muzzle.y = gunY + Math.sin(aim) * along + Math.cos(aim) * across;
    this.hideBelowWater(sink);
  }

  destroy(): void {
    for (const image of [this.body, this.gun, this.ripple]) image.destroy();
  }

  /** Hops into water and back out of it, with splashes. Returns how far to lower the body, px. */
  private wade(
    x: number,
    feetY: number,
    wading: boolean,
    moving: boolean,
    deltaMs: number,
    depthAt: (feetY: number) => number,
  ): number {
    const before = this.submerged;
    this.submerged = wading
      ? Math.min(1, before + deltaMs / JUMP_IN_MS)
      : Math.max(0, before - deltaMs / JUMP_OUT_MS);
    const standing = this.submerged === 1;

    if (standing && before < 1) {
      this.droplets.explode(14, x, feetY);
      this.wakeMs = 0;
    } else if (!standing && before === 1) {
      this.droplets.explode(7, x, feetY);
    } else if (standing && moving && (this.wakeMs += deltaMs) >= WAKE_MS) {
      this.wakeMs = 0;
      this.droplets.explode(2, x, feetY);
    }

    // Just behind the body, which hides the far side of the rings.
    this.ripple
      .setVisible(standing)
      .setTexture(`ripple-${Math.floor(this.body.scene.time.now / RIPPLE_FRAME_MS) % RIPPLE_FRAMES}`)
      .setPosition(Math.round(x), Math.round(feetY) - 0.5)
      .setDepth(depthAt(feetY - 0.2));

    const hop = Math.sin(this.submerged * Math.PI) * JUMP_HEIGHT;
    return Math.round(this.submerged * WATER_DEPTH - hop);
  }
}
