import type Phaser from 'phaser';
import { isResting, type ThrownSaw } from '../sim/simulation';
import { chainsawTexture } from './weaponArt';

const SPIN = 0.42; // radians per tick at full speed
const FULL_SPEED = 4; // px per tick
const LIFT = 5; // above the ground while flying, px
const CHAIN_STEP_TICKS = 3;
const FADE_TICKS = 30;

/** A chainsaw spinning through the air, then sputtering out on the ground. */
export class ThrownSawView {
  readonly image: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly side: number;

  constructor(
    scene: Phaser.Scene,
    private readonly saw: ThrownSaw,
    shadowDepth: number,
  ) {
    this.shadow = scene.add.ellipse(saw.x, saw.y, 16, 6, 0x000000, 0.4).setDepth(shadowDepth);
    this.image = scene.add.image(saw.x, saw.y, chainsawTexture(0, false, false));
    this.side = saw.vx < 0 ? -1 : 1;
  }

  update(alpha: number, deltaMs: number, depthAt: (feetY: number) => number): void {
    const { x, y, vx, vy, ticksLeft, isBloody } = this.saw;
    const speed = Math.min(1, Math.hypot(vx, vy) / FULL_SPEED);
    const drawX = x - vx * (1 - alpha);
    const drawY = y - vy * (1 - alpha);
    const isRunning = !isResting(this.saw);
    const fade = Math.min(1, ticksLeft / FADE_TICKS);
    this.shadow.setPosition(drawX, drawY + 4).setAlpha(fade * 0.4);
    this.image
      .setTexture(chainsawTexture(isRunning ? Math.floor(ticksLeft / CHAIN_STEP_TICKS) : 0, isBloody, false))
      .setPosition(drawX, drawY - Math.round(LIFT * speed))
      .setAlpha(fade)
      .setDepth(depthAt(drawY + 4));
    if (isRunning) this.image.rotation += (this.side * SPIN * speed * deltaMs * 60) / 1000;
  }

  destroy(): void {
    this.image.destroy();
    this.shadow.destroy();
  }
}
