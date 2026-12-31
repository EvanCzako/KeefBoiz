import type Phaser from 'phaser';

// Shadows on the ground. By day the sun is up and to the left, so everything casts
// its own outline down and to the right. At night there's just a dark patch underneath.

/** How far a shadow reaches for each pixel of height. */
const REACH_X = 0.55;
const REACH_Y = 0.38;
const DAY = { color: '#120c24', alpha: 0.34 };
const NIGHT = { color: '#000000', alpha: 0.38 };

export interface ShadowSource {
  /** A canvas texture, made up of equal frames numbered from 0, or a single picture. */
  texture: string;
  frameWidth: number;
  frameHeight: number;
  /** How wide the patch at night is, px. */
  footWidth: number;
}

export class Shadow {
  readonly image: Phaser.GameObjects.Image;

  constructor(
    scene: Phaser.Scene,
    source: ShadowSource,
    private readonly night: boolean,
    depth: number,
  ) {
    const key = night ? patchTexture(scene, source.footWidth) : castTexture(scene, source);
    this.image = scene.add.image(0, 0, key, night ? undefined : 0).setDepth(depth);
    this.image.setAlpha(night ? NIGHT.alpha : DAY.alpha);
    // By day, line up the bottom middle of the original with the top of the shadow.
    if (!night) this.image.setOrigin(source.frameWidth / 2 / this.image.width, 0);
  }

  /** `feetY` is the bottom of whatever casts it, and `frame` the one it's showing. */
  place(x: number, feetY: number, frame = 0): void {
    this.image.setPosition(Math.round(x), Math.round(feetY) - 1);
    if (!this.night && this.image.frame.name !== String(frame)) this.image.setFrame(frame, false, false);
  }
}

/** A flat oval, made the first time it's needed. */
function patchTexture(scene: Phaser.Scene, width: number): string {
  const key = `shadow-patch-${width}`;
  if (scene.textures.exists(key)) return key;
  const height = Math.max(4, Math.round(width * 0.42));
  const texture = scene.textures.createCanvas(key, width, height)!;
  const ctx = texture.getContext();
  ctx.fillStyle = NIGHT.color;
  for (let y = 0; y < height; y++) {
    const half = Math.round((width / 2) * Math.sqrt(1 - ((y + 0.5 - height / 2) / (height / 2)) ** 2));
    ctx.fillRect(width / 2 - half, y, half * 2, 1);
  }
  texture.refresh();
  return key;
}

/** Every frame of a texture as a flat outline, slanted away from the sun. Made the first time it's needed. */
function castTexture(scene: Phaser.Scene, { texture, frameWidth, frameHeight }: ShadowSource): string {
  const key = `shadow-${texture}`;
  if (scene.textures.exists(key)) return key;
  const source = scene.textures.get(texture).getSourceImage() as HTMLCanvasElement;
  const pixels = source.getContext('2d')!.getImageData(0, 0, source.width, source.height).data;
  const columns = source.width / frameWidth;
  const rows = source.height / frameHeight;
  const width = frameWidth + Math.ceil(frameHeight * REACH_X);
  const height = Math.ceil(frameHeight * REACH_Y) + 1;

  const cast = scene.textures.createCanvas(key, width * columns, height * rows)!;
  const ctx = cast.getContext();
  ctx.fillStyle = DAY.color;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [left, top] = [column * width, row * height];
      for (let y = 0; y < frameHeight; y++) {
        const up = frameHeight - 1 - y;
        for (let x = 0; x < frameWidth; x++) {
          const i = ((row * frameHeight + y) * source.width + column * frameWidth + x) * 4;
          if (pixels[i + 3] > 0) ctx.fillRect(left + x + Math.round(up * REACH_X), top + Math.round(up * REACH_Y), 1, 1);
        }
      }
      cast.add(row * columns + column, 0, left, top, width, height);
    }
  }
  cast.refresh();
  return key;
}
