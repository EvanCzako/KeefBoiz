import Phaser from 'phaser';
import { PROP_TYPES, type Facing, type Prop } from '../sim/props';
import type { Player } from '../sim/simulation';
import { CharacterView, FEET_OFFSET } from './CharacterView';
import { playerSheet, RIPPLE_FRAMES } from './textures';
import type { Glow } from './Darkness';
import { HELD_WEAPONS, MUZZLE_FLASH_LOOKS } from './weaponArt';

const WALK_FRAME_MS = 105;
const WADE_FRAME_MS = 210;
const WATER_DEPTH = 3; // px of leg under water
const JUMP_IN_MS = 280;
const JUMP_OUT_MS = 220; // quicker, since they're back to full speed
const JUMP_HEIGHT = 6;
const BED_DROP = 9; // how far down the bed they lie, which puts their head on the pillow, px
const SNORE_MS = 1700; // for each Z to float up
const SEAT_RAISE = 3; // how far sitting lifts their feet off the ground, px
const SIT_MS = 160; // to get into or out of a chair
const SIT_HOP = 4;
const FLASH_MS = 50; // how long the flash itself shows
/**
 * The light from it fades for longer than the gun takes to fire again, and is fairly
 * weak, so that holding the trigger flickers gently instead of strobing.
 */
const FLASH_GLOW_MS = 220;
const FLASHES = {
  gun: { size: 1, glow: { color: 0xffc878, scale: 0.75, alpha: 0.55 } },
  rocketLauncher: { size: 2, glow: { color: 0xffa860, scale: 1.2, alpha: 0.9 } },
};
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
  private readonly flash: Phaser.GameObjects.Image;
  private flashKind: keyof typeof FLASHES = 'gun';
  private flashAgeMs = Infinity;
  private readonly snore: Phaser.GameObjects.Image;
  private wasSeated = false;
  /** Where they were drawn when they last sat down or got up, and how long ago that was. */
  private hop = { x: 0, y: 0, ms: SIT_MS };

  constructor(
    scene: Phaser.Scene,
    readonly player: Player,
    look: number,
    private readonly droplets: Phaser.GameObjects.Particles.ParticleEmitter,
    night: boolean,
    shadowDepth: number,
    flashDepth: number,
  ) {
    super(scene, playerSheet(look), player.x, player.y, night, shadowDepth);
    this.previous = { x: player.x, y: player.y };
    this.ripple = scene.add.image(player.x, player.y, 'ripple-0').setVisible(false);
    this.gun = scene.add.image(player.x, player.y, HELD_WEAPONS[player.weapon].key);
    this.snore = scene.add.image(0, 0, 'snore').setDepth(flashDepth).setVisible(false);
    this.flash = scene.add.image(0, 0, 'muzzleFlash-0').setOrigin(0, 0.5).setDepth(flashDepth).setVisible(false);
  }

  /** Lights up the end of the barrel. */
  shoot(weapon: keyof typeof FLASHES, look: number): void {
    this.flashKind = weapon;
    this.flashAgeMs = 0;
    this.flash.setTexture(`muzzleFlash-${look % MUZZLE_FLASH_LOOKS}`).setScale(FLASHES[weapon].size);
  }

  /** The light from their last shot, if there's any left. */
  get flashGlow(): Glow | null {
    const left = 1 - this.flashAgeMs / FLASH_GLOW_MS;
    if (left <= 0) return null;
    const { color, scale, alpha } = FLASHES[this.flashKind].glow;
    return { ...this.muzzle, color, scale, alpha: alpha * left };
  }

  /** Call before each simulation tick, so that movement can be smoothed between ticks. */
  beforeTick(): void {
    this.previous = { x: this.player.x, y: this.player.y };
  }

  /** `seat` is the chair or bed they're in, if any. */
  update(
    alpha: number,
    seat: Prop | undefined,
    isWading: (x: number, y: number) => boolean,
    deltaMs: number,
    depthAt: (feetY: number) => number,
  ): void {
    const { player, previous } = this;
    const { aim, weapon, sickness } = player;
    const seatFacing = seat?.facing;
    const seated = seat !== undefined;
    const lying = seat?.kind === 'bed';
    if (seated !== this.wasSeated) {
      this.wasSeated = seated;
      this.hop = { x: previous.x, y: previous.y, ms: 0 };
    }
    // Sitting and standing are instant in the simulation, so smooth them over here.
    this.hop.ms = Math.min(SIT_MS, this.hop.ms + deltaMs);
    const hopped = this.hop.ms / SIT_MS;
    const x = Phaser.Math.Linear(this.hop.x, Phaser.Math.Linear(previous.x, player.x, alpha), hopped);
    const y = Phaser.Math.Linear(this.hop.y, Phaser.Math.Linear(previous.y, player.y, alpha), hopped);
    const velocity = { x: player.x - previous.x, y: player.y - previous.y };
    const wading = isWading(x, y);
    this.animate({
      x,
      y,
      facing: aim,
      velocity,
      sickness,
      seatFacing,
      lying,
      walkFrameMs: wading ? WADE_FRAME_MS : WALK_FRAME_MS,
      deltaMs,
      depthAt,
    });

    const moving = velocity.x !== 0 || velocity.y !== 0;
    const raise = (lying ? -BED_DROP : seated ? SEAT_RAISE : 0) + Math.round(Math.sin(hopped * Math.PI) * SIT_HOP);
    const sink = this.wade(x, y + FEET_OFFSET, wading, moving, deltaMs, depthAt) - raise;
    this.body.y += sink;
    // Water is too dark to show one, and in a chair it would only double up with the chair's.
    this.shadow.image.setVisible(!seated && this.submerged === 0);
    // In front of the chair and any table beside it, unless the chair is turned
    // away: then its back hides theirs.
    const chairFeet = player.y + PROP_TYPES.chair.halfHeight;
    // In bed, that's between its two halves, which tucks them in.
    const depthY = lying ? player.y + PROP_TYPES.bed.halfHeight + 0.5 : seated ? chairFeet + (seatFacing === 'up' ? -0.3 : 1.5) : y + FEET_OFFSET;
    this.body.setDepth(depthAt(depthY));

    const { handY } = GRIPS[this.facing];
    let { handX, flipGun } = GRIPS[this.facing];
    const { key, width, height, hand, muzzle, bulky } = HELD_WEAPONS[weapon];
    if (seated) flipGun = Math.cos(aim) < 0; // they can aim any way at all, so keep it upright
    else if (bulky && this.facing === 'down') flipGun = !flipGun; // moves it to the outside of the hand

    // From behind, hold the gun on whichever side it points, or the head would hide it.
    if (Math.abs(Math.cos(aim)) > 0.12) this.leftHandedUp = Math.cos(aim) < 0;
    if (this.facing === 'up' && this.leftHandedUp) {
      handX = -handX;
      if (!seated) flipGun = !flipGun;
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
      .setDepth(depthAt(depthY + (this.facing === 'up' ? -0.1 : 0.1)));

    const along = muzzle.x - hand.x;
    const across = (muzzle.y - hand.y) * (flipGun ? -1 : 1);
    this.muzzle.x = gunX + Math.cos(aim) * along - Math.sin(aim) * across;
    this.muzzle.y = gunY + Math.sin(aim) * along + Math.cos(aim) * across;
    this.hideBelowWater(lying ? 0 : sink);
    this.gun.setVisible(!lying);
    const snoring = lying && hopped === 1;
    this.snore.setVisible(snoring);
    if (snoring) {
      const risen = (this.body.scene.time.now % SNORE_MS) / SNORE_MS;
      this.snore
        .setPosition(Math.round(x + 7 + Math.sin(risen * 6) * 2), Math.round(y - 6 - risen * 13))
        .setAlpha(Math.min(1, (1 - risen) * 2));
    }

    this.flash.setVisible(this.flashAgeMs < FLASH_MS).setPosition(this.muzzle.x, this.muzzle.y).setRotation(aim);
    this.flashAgeMs += deltaMs;
  }

  destroy(): void {
    for (const image of [this.body, this.gun, this.ripple, this.flash, this.snore, this.shadow.image]) image.destroy();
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
