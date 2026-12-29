import type Phaser from 'phaser';
import { gasRadius, type GasCloud } from '../sim/simulation';
import { GAS_PUFFS } from './weaponArt';

const PUFFS = 20;
const FADE_TICKS = 110;

/** A cloud made of overlapping puffs that drift around its middle. */
export class GasView {
  private readonly puffs: { image: Phaser.GameObjects.Image; angle: number; reach: number; speed: number }[];

  constructor(
    scene: Phaser.Scene,
    private readonly cloud: GasCloud,
    depth: number,
  ) {
    this.puffs = Array.from({ length: PUFFS }, (_, i) => ({
      image: scene.add.image(cloud.x, cloud.y, `gas-${i % GAS_PUFFS}`).setDepth(depth).setFlipX(i % 2 === 0),
      angle: i * 2.4, // the golden angle, which spreads them evenly
      reach: Math.sqrt((i + 0.5) / PUFFS) * 0.85,
      speed: (i % 2 === 0 ? 1 : -1) * (0.12 + (i % 5) * 0.04),
    }));
  }

  update(timeMs: number): void {
    const { x, y, ticksLeft } = this.cloud;
    const seconds = timeMs / 1000;
    const radius = gasRadius(this.cloud);
    this.puffs.forEach(({ image, angle, reach, speed }, i) => {
      const turned = angle + seconds * speed;
      const breathing = 1 + 0.08 * Math.sin(seconds * 1.7 + i);
      image
        .setPosition(
          Math.round(x + Math.cos(turned) * reach * radius * breathing),
          Math.round(y + Math.sin(turned) * reach * radius * breathing * 0.85 - 4),
        )
        .setAlpha(0.42 * Math.min(1, ticksLeft / FADE_TICKS));
    });
  }

  destroy(): void {
    for (const { image } of this.puffs) image.destroy();
  }
}
