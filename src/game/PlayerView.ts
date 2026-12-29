import type Phaser from 'phaser';
import type { Player } from '../sim/simulation';
import type { Sickness } from '../sim/sickness';
import type { WeaponKind } from '../sim/weapons';
import { CharacterView, FEET_OFFSET, type Facing } from './CharacterView';
import { HELD_WEAPONS } from './weaponArt';

const WALK_FRAME_MS = 105;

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

  constructor(scene: Phaser.Scene, player: Player) {
    super(scene, 'player', player.x, player.y);
    this.gun = scene.add.image(player.x, player.y, HELD_WEAPONS[player.weapon].key);
  }

  update(
    x: number,
    y: number,
    aim: number,
    weapon: WeaponKind,
    velocity: { x: number; y: number },
    sickness: Sickness,
    deltaMs: number,
    depthAt: (feetY: number) => number,
  ): void {
    this.animate({ x, y, facing: aim, velocity, sickness, walkFrameMs: WALK_FRAME_MS, deltaMs, depthAt });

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
    const gunY = y + handY + this.bob;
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
  }
}
