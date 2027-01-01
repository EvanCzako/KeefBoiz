import Phaser from 'phaser';
import {
  FRAME_HEIGHT,
  FRAME_WIDTH,
  HEAVE_POSE,
  IDLE_POSES,
  POSE_COUNT,
  poseBob,
  SIT_POSES,
  SPEW_POSES,
  VIEWS,
  WALK_POSES,
  type View,
} from './characterArt';
import { Shadow } from './shadows';
import type { Facing } from '../sim/props';
import { SPEW_FROM, SPEW_UNTIL, type Sickness } from '../sim/sickness';

const IDLE_FRAME_MS = 550;
const SPEW_FRAME_TICKS = 5;
const HURT_FLASH_MS = 90;
const QUEASY_TINT = 0xd2ee9a;
/** From a character's position in the simulation to the bottom of their sprite. */
export const FEET_OFFSET = 5;

const FACINGS: Record<Facing, { view: View; angle: number }> = {
  right: { view: 'side', angle: 0 },
  down: { view: 'down', angle: Math.PI / 2 },
  left: { view: 'side', angle: Math.PI },
  up: { view: 'up', angle: -Math.PI / 2 },
};
// Past 45 degrees, so that facing along a diagonal doesn't flip back and forth.
const TURN_THRESHOLD = Phaser.Math.DegToRad(52);

const angleBetween = (a: number, b: number) => Math.abs(Phaser.Math.Angle.Wrap(a - b));

interface Motion {
  x: number;
  y: number;
  facing: number; // radians
  velocity: { x: number; y: number }; // only the direction matters; zero is standing still
  sickness: Sickness;
  /** Which way their chair faces, if they're sitting. They face the same way, wherever they aim. */
  seatFacing?: Facing;
  lying?: boolean; // in bed
  walkFrameMs: number;
  deltaMs: number;
  depthAt: (feetY: number) => number;
}

/** An animated body: faces one way, and walks the way it moves. */
export class CharacterView {
  readonly body: Phaser.GameObjects.Image;
  protected readonly shadow: Shadow;
  protected facing: Facing = 'down';
  /** How far the current pose shifts the upper body down, px. */
  protected bob = 0;
  private animationTime = 0;
  private wasMoving = false;
  private queasy = false;
  private flashMs = 0;

  constructor(scene: Phaser.Scene, sheet: string, x: number, y: number, night: boolean, shadowDepth: number) {
    const source = { texture: sheet, frameWidth: FRAME_WIDTH, frameHeight: FRAME_HEIGHT, footWidth: 14 };
    this.shadow = new Shadow(scene, source, night, shadowDepth);
    this.body = scene.add.image(x, y + FEET_OFFSET, sheet, 0).setOrigin(0.5, 1);
  }

  hurt(): void {
    this.flashMs = HURT_FLASH_MS;
    this.body.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
  }

  protected fadeFlash(deltaMs: number): void {
    if (this.flashMs > 0 && (this.flashMs -= deltaMs) <= 0) this.clearFlash();
  }

  protected clearFlash(): void {
    this.flashMs = 0;
    this.resetTint();
  }

  /** Turns them green while they feel ill. */
  private setQueasy(queasy: boolean): void {
    if (queasy === this.queasy) return;
    this.queasy = queasy;
    this.resetTint();
  }

  /** Goes back to their normal colour for now, which might be green. */
  protected resetTint(): void {
    this.body.setTint(this.queasy ? QUEASY_TINT : 0xffffff).setTintMode(Phaser.TintModes.MULTIPLY);
  }

  /** Hides whatever part of the body is under water. Call once it's been posed. */
  protected hideBelowWater(depth: number): void {
    if (depth > 0) this.body.setCrop(0, 0, FRAME_WIDTH, FRAME_HEIGHT - depth);
    else if (this.body.isCropped) this.body.setCrop();
  }

  protected animate({ x, y, facing, velocity, sickness, seatFacing, lying, walkFrameMs, deltaMs, depthAt }: Motion): void {
    if (seatFacing) {
      this.facing = seatFacing;
    } else if (angleBetween(facing, FACINGS[this.facing].angle) > TURN_THRESHOLD) {
      this.facing = (Object.keys(FACINGS) as Facing[]).reduce((best, candidate) =>
        angleBetween(facing, FACINGS[candidate].angle) < angleBetween(facing, FACINGS[best].angle)
          ? candidate
          : best,
      );
    }
    const { view, angle } = FACINGS[this.facing];

    const moving = !seatFacing && (velocity.x !== 0 || velocity.y !== 0);
    if (moving !== this.wasMoving) this.animationTime = 0;
    this.wasMoving = moving;
    this.animationTime += deltaMs;
    const poses = lying ? IDLE_POSES : seatFacing ? SIT_POSES : moving ? WALK_POSES : IDLE_POSES;
    let step = Math.floor(this.animationTime / (moving ? walkFrameMs : IDLE_FRAME_MS)) % poses.length;
    // Play the walk in reverse when backing away from the direction faced.
    const forward = velocity.x * Math.cos(angle) + velocity.y * Math.sin(angle);
    if (moving && forward < -0.01) step = poses.length - 1 - step;
    const pose = retchingPose(sickness) ?? poses[step];
    this.bob = poseBob(pose);
    this.setQueasy(sickness.nauseaTicks > 0);

    const feetY = y + FEET_OFFSET;
    const frame = VIEWS.indexOf(view) * POSE_COUNT + pose;
    this.shadow.place(x, feetY, frame);
    this.body
      .setPosition(x, feetY)
      .setFrame(frame)
      .setFlipX(this.facing === 'left')
      .setDepth(depthAt(feetY));
  }
}

/** The frame for this moment of being sick, or null if they're keeping it down. */
function retchingPose({ retchTicks }: Sickness): number | null {
  if (retchTicks === 0) return null;
  if (retchTicks > SPEW_FROM || retchTicks <= SPEW_UNTIL) return HEAVE_POSE;
  return SPEW_POSES[Math.floor(retchTicks / SPEW_FRAME_TICKS) % SPEW_POSES.length];
}

/** Splits a drawn character sheet into numbered frames, row by row. */
export function addCharacterFrames(texture: Phaser.Textures.Texture): void {
  for (let i = 0; i < VIEWS.length * POSE_COUNT; i++) {
    const column = i % POSE_COUNT;
    const row = Math.floor(i / POSE_COUNT);
    texture.add(i, 0, column * FRAME_WIDTH, row * FRAME_HEIGHT, FRAME_WIDTH, FRAME_HEIGHT);
  }
}
