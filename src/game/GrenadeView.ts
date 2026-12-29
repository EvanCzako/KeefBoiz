import type Phaser from 'phaser';
import type { Grenade } from '../sim/simulation';
import { WEAPONS } from '../sim/weapons';

// The simulation only knows where a grenade is on the ground. The hops are for show.
const HOPS = [
  { ticks: 30, height: 18 },
  { ticks: 15, height: 6 },
  { ticks: 8, height: 2 },
];
const SWELL_TICKS = 24; // before it bursts

/** A thrown fish: tumbles through the air, flops to a stop, then swells up. */
export class GrenadeView {
  readonly image: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly spin: number;

  constructor(
    scene: Phaser.Scene,
    private readonly grenade: Grenade,
    shadowDepth: number,
  ) {
    this.shadow = scene.add.ellipse(grenade.x, grenade.y, 9, 4, 0x000000, 0.4).setDepth(shadowDepth);
    this.image = scene.add.image(grenade.x, grenade.y, 'fish');
    this.spin = grenade.vx < 0 ? -1 : 1;
  }

  update(alpha: number, depthAt: (feetY: number) => number): void {
    const { x, y, vx, vy, ticksLeft } = this.grenade;
    const age = WEAPONS.fishGrenade.lifeTicks - ticksLeft + alpha;
    let height = 0;
    let start = 0;
    for (const hop of HOPS) {
      const progress = (age - start) / hop.ticks;
      if (progress >= 0 && progress < 1) height = hop.height * 4 * progress * (1 - progress);
      start += hop.ticks;
    }
    const airborne = Math.min(age, start) / start;
    const swell = Math.max(0, 1 - ticksLeft / SWELL_TICKS);
    const drawX = x - vx * (1 - alpha);
    const drawY = y - vy * (1 - alpha);
    this.shadow.setPosition(drawX, drawY + 3);
    this.image
      .setPosition(drawX + (swell > 0 ? Math.sin(age * 2.5) * swell : 0), drawY - height)
      // Slows as it goes, and always ends up lying flat.
      .setRotation(this.spin * Math.PI * 4 * (1 - (1 - airborne) ** 2))
      .setScale(1 + swell * 0.5)
      .setDepth(depthAt(drawY + 3));
  }

  destroy(): void {
    this.image.destroy();
    this.shadow.destroy();
  }
}
