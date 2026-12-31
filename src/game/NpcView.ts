import Phaser from 'phaser';
import { NPC_MAX_HP, type Npc } from '../sim/npcs';
import { VILLAGER_LOOKS } from './characterArt';
import { CharacterView, FEET_OFFSET } from './CharacterView';

const WALK_FRAME_MS = 190;
const PANIC_FRAME_MS = 95;
const HURT_FLASH_MS = 90;
const BODY_LASTS_MS = 5000;
const BAR_WIDTH = 14;
const BAR_HEIGHT_ABOVE = 20; // px above the npc's position

export const villagerSheet = (look: number) => `villager-${look % VILLAGER_LOOKS.length}`;

/** Draws one npc, with a health bar once they've been hurt. */
export class NpcView extends CharacterView {
  private readonly barBack: Phaser.GameObjects.Rectangle;
  private readonly bar: Phaser.GameObjects.Rectangle;
  private previous: { x: number; y: number };
  private flashMs = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly npc: Npc,
    look: number,
    barDepth: number,
    night: boolean,
    shadowDepth: number,
  ) {
    super(scene, villagerSheet(look), npc.x, npc.y, night, shadowDepth);
    this.previous = { x: npc.x, y: npc.y };
    const makeBar = (width: number, height: number, color: number) =>
      scene.add.rectangle(0, 0, width, height, color).setDepth(barDepth).setVisible(false);
    this.barBack = makeBar(BAR_WIDTH + 2, 4, 0x0f0b14);
    this.bar = makeBar(BAR_WIDTH, 2, 0x7fb85c).setOrigin(0, 0.5);
  }

  /** Call before each simulation tick, so that movement can be smoothed between ticks. */
  beforeTick(): void {
    this.previous = { x: this.npc.x, y: this.npc.y };
  }

  hurt(): void {
    this.flashMs = HURT_FLASH_MS;
    this.body.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
  }

  update(alpha: number, deltaMs: number, depthAt: (feetY: number) => number): void {
    const { npc, previous } = this;
    const x = Phaser.Math.Linear(previous.x, npc.x, alpha);
    const y = Phaser.Math.Linear(previous.y, npc.y, alpha);
    this.animate({
      x,
      y,
      facing: npc.facing,
      velocity: { x: npc.x - previous.x, y: npc.y - previous.y },
      sickness: npc.sickness,
      walkFrameMs: npc.panicTicks > 0 ? PANIC_FRAME_MS : WALK_FRAME_MS,
      deltaMs,
      depthAt,
    });

    if (this.flashMs > 0 && (this.flashMs -= deltaMs) <= 0) this.clearFlash();

    const health = npc.hp / NPC_MAX_HP;
    const top = y - BAR_HEIGHT_ABOVE;
    this.barBack.setPosition(x, top).setVisible(health < 1);
    this.bar
      .setPosition(x - BAR_WIDTH / 2, top)
      .setScale(health, 1)
      .setFillStyle(health > 0.5 ? 0x7fb85c : 0xe2542f)
      .setVisible(health < 1);
  }

  /** Falls over, lies there for a while, then fades away. */
  die(groundDepth: number): void {
    this.barBack.destroy();
    this.bar.destroy();
    this.shadow.image.destroy();
    this.clearFlash();
    const { body, npc } = this;
    const side = body.flipX ? -1 : 1;
    body.setOrigin(0.5).setPosition(npc.x, npc.y + FEET_OFFSET - body.height / 2);
    this.scene.tweens.add({
      targets: body,
      angle: -90 * side,
      y: npc.y,
      duration: 260,
      ease: 'Quad.In',
      onComplete: () => body.setDepth(groundDepth),
    });
    this.scene.tweens.add({
      targets: body,
      alpha: 0,
      delay: BODY_LASTS_MS,
      duration: 800,
      onComplete: () => body.destroy(),
    });
  }

  private clearFlash(): void {
    this.flashMs = 0;
    this.resetTint();
  }
}
