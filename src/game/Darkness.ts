import type Phaser from 'phaser';

/** The colour that unlit places are multiplied by. White would turn the darkness off. */
const AMBIENT = 0x6570a8;
/** Extra room around the view, since the camera moves after this is drawn, px. */
const MARGIN = 48;

export interface Glow {
  x: number;
  y: number;
  color: number;
  /** Defaults to 'glow', which is an oval. */
  texture?: string;
  /** Relative to the texture. */
  scale: number;
  alpha: number;
}

/**
 * Dims everything drawn below it, except where there's light. Each frame it fills a
 * picture with the ambient colour, adds the lights, and multiplies the scene by it.
 * One of its pixels is one art pixel, so that light looks as chunky as the rest.
 */
export class Darkness {
  private readonly picture: Phaser.GameObjects.RenderTexture;

  constructor(
    private readonly scene: Phaser.Scene,
    depth: number,
  ) {
    this.picture = scene.add.renderTexture(0, 0, 2, 2).setOrigin(0, 0).setDepth(depth).setBlendMode('MULTIPLY');
  }

  /** `centre` is where to look before the camera has drawn its first frame. */
  draw(glows: Iterable<Glow>, centre: { x: number; y: number }): void {
    const { picture } = this;
    const { width: screenWidth, height: screenHeight, zoom, worldView } = this.scene.cameras.main;
    const width = 2 * Math.ceil(screenWidth / zoom / 2 + MARGIN);
    const height = 2 * Math.ceil(screenHeight / zoom / 2 + MARGIN);
    if (picture.width !== width || picture.height !== height) picture.resize(width, height);

    const { x: middleX, y: middleY } = worldView.width > 0 ? { x: worldView.centerX, y: worldView.centerY } : centre;
    const left = Math.round(middleX - width / 2);
    const top = Math.round(middleY - height / 2);
    picture.setPosition(left, top);
    picture.fill(AMBIENT);

    for (const { x, y, color, scale, alpha, texture = 'glow' } of glows) {
      const { width: glowWidth, height: glowHeight } = this.scene.textures.getFrame(texture);
      const atX = Math.round(x) - left;
      const atY = Math.round(y) - top;
      const reachX = (glowWidth / 2) * scale;
      const reachY = (glowHeight / 2) * scale;
      if (atX < -reachX || atY < -reachY || atX > width + reachX || atY > height + reachY) continue;
      picture.stamp(texture, undefined, atX, atY, { tint: color, scale, alpha, blendMode: 1 /* ADD */ });
    }
    picture.render();
  }
}
