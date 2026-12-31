import type Phaser from 'phaser';
import type { LooseBarrel } from '../sim/simulation';
import { barrelFlameTexture, CAMPFIRE_FRAMES } from './propArt';

const LIFT = 5; // how far its middle is above the ground, px
const HOLE = 5; // from its middle, px
const FLAME_LENGTH = 11;
const FLAME_STEP_MS = 60;
const TRAIL_EVERY_MS = 35;

/** A pierced barrel, thrown around by the flame jetting out of its side. */
export class LooseBarrelView {
  readonly image: Phaser.GameObjects.Image;
  private readonly flame: Phaser.GameObjects.Image;
  private readonly halo: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  /** Which side the hole is on, which stays the same however it turns: the side it was hit from. */
  private readonly holeOnRight: boolean;
  private trail = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly barrel: LooseBarrel,
    shadowDepth: number,
    haloDepth: number,
    private readonly leaveTrail: (x: number, y: number) => void,
  ) {
    const { x, y, heading } = barrel;
    this.holeOnRight = Math.cos(heading) < 0;
    this.shadow = scene.add.ellipse(x, y, 15, 7, 0x000000, 0.4).setDepth(shadowDepth);
    this.flame = scene.add.image(x, y, barrelFlameTexture(1, 0)).setOrigin(0.5, 1);
    this.image = scene.add.image(x, y, 'barrel');
    this.halo = scene.add.image(x, y, 'light-halo').setDepth(haloDepth).setBlendMode('ADD');
  }

  update(alpha: number, delta: number, depthAt: (feetY: number) => number): void {
    const { x, y, vx, vy, heading } = this.barrel;
    const drawX = x - vx * (1 - alpha);
    const drawY = y - vy * (1 - alpha);
    const depth = depthAt(drawY + 4);
    const [backX, backY] = [-Math.cos(heading), -Math.sin(heading)];
    const [holeX, holeY] = [drawX + backX * HOLE, drawY - LIFT + backY * HOLE];

    this.shadow.setPosition(drawX, drawY + 4);
    this.image
      .setPosition(drawX, drawY - LIFT)
      .setRotation(heading - (this.holeOnRight ? Math.PI : 0))
      .setDepth(depth);
    const frame = Math.floor(this.image.scene.time.now / FLAME_STEP_MS) % CAMPFIRE_FRAMES;
    this.flame
      .setTexture(barrelFlameTexture(1, frame))
      .setPosition(holeX, holeY)
      .setRotation(heading - Math.PI / 2) // its picture points up
      .setDepth(depth + 0.00001);
    const [tipX, tipY] = [holeX + backX * FLAME_LENGTH, holeY + backY * FLAME_LENGTH];
    this.halo.setPosition(tipX, tipY);

    this.trail += delta;
    if (this.trail < TRAIL_EVERY_MS) return;
    this.trail = 0;
    this.leaveTrail(tipX, tipY);
  }

  destroy(): void {
    for (const image of [this.image, this.flame, this.halo, this.shadow]) image.destroy();
  }
}
