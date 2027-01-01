import Phaser from 'phaser';
import { isBench, footKind, PROP_TYPES, type Facing, type Prop } from '../sim/props';
import { TICK_RATE, type Player } from '../sim/simulation';
import { CharacterView, FEET_OFFSET } from './CharacterView';
import { playerSheet, RIPPLE_FRAMES } from './textures';
import type { Glow } from './Darkness';
import { chainsawTexture, HELD_WEAPONS, MUZZLE_FLASH_LOOKS, punchTexture } from './weaponArt';

const WALK_FRAME_MS = 105;
const WADE_FRAME_MS = 210;
const WATER_DEPTH = 3; // px of leg under water
const JUMP_IN_MS = 280;
const JUMP_OUT_MS = 220; // quicker, since they're back to full speed
const JUMP_HEIGHT = 6;
const BED_DROP = 9; // how far down the bed they lie, which puts their head on the pillow, px
const SNORE_MS = 1700; // for each Z to float up, or bubble in the bath
const STAGGER_MS = 550; // on fainting, before they fall
const FALL_MS = 280;
const STARS = 3; // circling their head afterwards
const CHAIN_STEP_MS = 45;
const BLOODY_MS = 12000; // how long a chainsaw stays that way after its last cut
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
/** How far the arm is out at each point in a punch, until `until` ms. */
const PUNCH_TIMELINE = [
  // Straight out, with no wind-up, so that it feels as quick as the click.
  { until: 65, stage: 2 },
  { until: 100, stage: 1 },
];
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
  /** Their usual fist, while they punch with the other one. */
  private readonly restingFist: Phaser.GameObjects.Image;
  private punchAgeMs = Infinity;
  private punchesWithOther = true; // swaps with every punch
  private leftHandedUp = false;
  private readonly ripple: Phaser.GameObjects.Image;
  private submerged = 0; // 0 on land to 1 standing in water
  private wakeMs = 0;
  private previous: { x: number; y: number };
  private readonly flash: Phaser.GameObjects.Image;
  private flashKind: keyof typeof FLASHES = 'gun';
  private flashAgeMs = Infinity;
  private readonly snore: Phaser.GameObjects.Image;
  private readonly stars: Phaser.GameObjects.Image[];
  private bloodyMs = 0;
  private hasFainted = false;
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
    this.restingFist = scene.add.image(0, 0, HELD_WEAPONS.fists.key).setVisible(false);
    this.stars = Array.from({ length: STARS }, () => scene.add.image(0, 0, 'star').setDepth(flashDepth).setVisible(false));
    this.snore = scene.add.image(0, 0, 'snore').setDepth(flashDepth).setVisible(false);
    this.flash = scene.add.image(0, 0, 'muzzleFlash-0').setOrigin(0, 0.5).setDepth(flashDepth).setVisible(false);
  }

  /** Lights up the end of the barrel. */
  shoot(weapon: keyof typeof FLASHES, look: number): void {
    this.flashKind = weapon;
    this.flashAgeMs = 0;
    this.flash.setTexture(`muzzleFlash-${look % MUZZLE_FLASH_LOOKS}`).setScale(FLASHES[weapon].size);
  }

  /** Throws a punch, with each hand in turn. */
  punch(): void {
    this.punchAgeMs = 0;
    this.punchesWithOther = !this.punchesWithOther;
  }

  /** For when their chainsaw has cut someone. */
  bloodySaw(): void {
    this.bloodyMs = BLOODY_MS;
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
    this.fadeFlash(deltaMs);
    const { player } = this;
    if (player.faintTicks > 0) {
      this.faint(((player.faintTicks + alpha) * 1000) / TICK_RATE, deltaMs, depthAt);
      return;
    }
    if (this.hasFainted) this.getUp();
    const { previous } = this;
    const { aim, weapon, sickness } = player;
    const seatFacing = seat?.facing;
    const seated = seat !== undefined;
    const lying = seat !== undefined && footKind(seat.kind) !== undefined;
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
    const chairFeet = player.y + Math.max(PROP_TYPES.chair.halfHeight, seat && isBench(seat.kind) ? PROP_TYPES[seat.kind].halfHeight : 0);
    // In a bed or bath, that's between its two halves, which tucks them in.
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

    const now = this.body.scene.time.now;
    // A running chainsaw judders about in their hands.
    const judder = player.sawing ? Math.floor(now / CHAIN_STEP_MS) % 2 : 0;
    this.bloodyMs = player.sawBackIn > 0 ? 0 : Math.max(0, this.bloodyMs - deltaMs); // the next one is clean
    const gunX = x + handX + Math.cos(aim) * judder;
    const gunY = y + handY + this.bob + sink + judder * 0.5;
    this.gun
      .setTexture(weapon === 'chainsaw' ? chainsawTexture(judder, this.bloodyMs > 0, true) : key)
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
    this.gun.setVisible(!lying && !(weapon === 'chainsaw' && player.sawBackIn > 0));
    this.restingFist.setVisible(false);
    if (weapon === 'fists') this.poseFists(x, gunY, handX, aim, lying);
    this.punchAgeMs += deltaMs;
    const snoring = lying && hopped === 1;
    this.snore.setVisible(snoring).setTexture(seat?.kind === 'bath' ? 'bubble' : 'snore');
    if (snoring) {
      const risen = (this.body.scene.time.now % SNORE_MS) / SNORE_MS;
      this.snore
        .setPosition(Math.round(x + 7 + Math.sin(risen * 6) * 2), Math.round(y - 6 - risen * 13))
        .setAlpha(Math.min(1, (1 - risen) * 2));
    }

    this.flash.setVisible(this.flashAgeMs < FLASH_MS).setPosition(this.muzzle.x, this.muzzle.y).setRotation(aim);
    this.flashAgeMs += deltaMs;
  }

  /** Their usual fist has already been put in place, as if it were a weapon. */
  private poseFists(x: number, handY: number, handX: number, aim: number, lying: boolean): void {
    const now = PUNCH_TIMELINE.find(({ until }) => this.punchAgeMs < until);
    this.gun.setFlipY(false).setOrigin(0.5).setRotation(0);
    if (!now) return;
    const { depth } = this.gun;
    if (this.punchesWithOther) {
      this.restingFist.setVisible(!lying).setPosition(x + handX, handY).setDepth(depth);
      // From the side, the other arm is beyond the body.
      const isSide = this.facing === 'left' || this.facing === 'right';
      this.gun.setPosition(isSide ? x + handX : x - handX, handY - (isSide ? 1 : 0));
      if (isSide) this.gun.setDepth(this.body.depth - 0.01);
    }
    this.gun.setTexture(punchTexture(now.stage)).setOrigin(0, 0.5).setFlipY(Math.cos(aim) < 0).setRotation(aim);
  }

  /** Staggers, falls over, then lies there seeing stars. */
  private faint(ms: number, deltaMs: number, depthAt: (feetY: number) => number): void {
    this.hasFainted = true;
    const { x, y, aim, sickness } = this.player;
    const still = { x: 0, y: 0 };
    this.animate({ x, y, facing: aim, velocity: still, sickness, walkFrameMs: WALK_FRAME_MS, deltaMs, depthAt });
    for (const image of [this.ripple, this.flash, this.snore, this.restingFist]) image.setVisible(false);
    this.flashAgeMs = Infinity;
    this.punchAgeMs = Infinity;
    this.body.setCrop();

    const side = this.body.flipX ? -1 : 1;
    const fallen = Phaser.Math.Clamp((ms - STAGGER_MS) / FALL_MS, 0, 1) ** 2;
    if (fallen === 0) {
      const sway = Math.sin((ms / STAGGER_MS) * Math.PI * 3);
      this.body.setOrigin(0.5, 1).setAngle(sway * 8).setX(x + sway);
    } else {
      const standingY = y + FEET_OFFSET - this.body.height / 2;
      this.body.setOrigin(0.5).setAngle(-90 * side * fallen).setPosition(x, Phaser.Math.Linear(standingY, y, fallen));
    }
    this.shadow.image.setVisible(fallen === 0);
    // It slips out of their hand and lands beside them, unless it is their hand.
    const { key } = HELD_WEAPONS[this.player.weapon];
    this.gun
      .setTexture(key)
      .setVisible(this.player.weapon !== 'fists')
      .setOrigin(0.5)
      .setFlipY(false)
      .setRotation(0.4 * side)
      .setPosition(x + side * 6, y + Phaser.Math.Linear(0, 9, Math.min(1, ms / STAGGER_MS) ** 2))
      .setDepth(depthAt(y + FEET_OFFSET + 1));

    this.stars.forEach((star, i) => {
      const turn = ms / 260 + (i * Math.PI * 2) / STARS;
      star
        .setVisible(fallen === 1)
        .setPosition(Math.round(x - side * 6 + Math.cos(turn) * 8), Math.round(y - 9 + Math.sin(turn) * 3));
    });
  }

  /** Back at the spawn, as if nothing had happened. */
  private getUp(): void {
    this.hasFainted = false;
    this.wasSeated = false;
    this.hop.ms = SIT_MS;
    this.submerged = 0;
    this.previous = { x: this.player.x, y: this.player.y };
    this.body.setOrigin(0.5, 1).setAngle(0);
    for (const star of this.stars) star.setVisible(false);
  }

  destroy(): void {
    for (const image of [...this.stars, this.body, this.gun, this.restingFist, this.ripple, this.flash, this.snore, this.shadow.image]) image.destroy();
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
