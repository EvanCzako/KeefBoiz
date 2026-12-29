import Phaser from 'phaser';
import type { Tile } from '../sim/world';
import type { PropKind } from '../sim/props';
import { drawPixels } from './pixels';
import { PROP_ART, PROP_DEBRIS_COLORS } from './propArt';
import { drawTileset, PALETTE, TILESET_HEIGHT, TILESET_WIDTH, WALL_TILES } from './tileset';

// Placeholder art drawn in code. To use real art, load images under the same
// texture keys in GameScene.preload() and drop the matching code here.

export const PROP_KINDS = Object.keys(PROP_DEBRIS_COLORS) as PropKind[];

export const debrisKey = (source: Tile | PropKind) => `debris-${source}`;

export function createTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists('tiles')) return; // the scene restarts for each new map

  draw(scene, 'tiles', TILESET_WIDTH, TILESET_HEIGHT, drawTileset);

  for (const { key, width, height, paint } of PROP_ART) draw(scene, key, width, height, paint);

  const drawDebris = (source: Tile | PropKind, color: string) =>
    draw(scene, debrisKey(source), 2, 2, (ctx) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 2, 2);
    });
  for (const tile of WALL_TILES) drawDebris(tile, PALETTE[tile].light);
  for (const kind of PROP_KINDS) drawDebris(kind, PROP_DEBRIS_COLORS[kind]);

  const playerColors = {
    o: '#1a1420',
    // Hat: light, main, shaded, band
    H: '#f27a62',
    h: '#d9483b',
    d: '#a8322f',
    D: '#7d2429',
    // Skin and face
    s: '#f0c090',
    S: '#cf9468',
    w: '#fff8ec',
    e: '#2a1d2e',
    m: '#a85a48',
    // Shirt: light, main, shaded
    B: '#66a5dc',
    b: '#3f7fbf',
    v: '#2d5d94',
    // Belt and buckle, trousers, boots
    l: '#5a3a24',
    g: '#e8c050',
    p: '#3a4a72',
    q: '#2b3654',
    k: '#6b4630',
  };
  draw(scene, 'player', 16, 20, (ctx) => {
    drawPixels(ctx, playerColors, [
      '....oooooooo....',
      '...ohHHhhhhho...',
      '..ohHHhhhhhhdo..',
      '..ohHhhhhhhhdo..',
      '..ohhhhhhhhddo..',
      '..oDDDDDDDDDDo..',
      '.oosssssssssSoo.',
      '.osssssssssssSo.',
      '.ossswessswesSo.',
      '.ossswessswesSo.',
      '..ossssssmmsSo..',
      '...oSSSSSSSSo...',
      '..obBBbbbbbvvo..',
      '.osbBBbbbbbvvSo.',
      '.osobbbbbbbvoSo.',
      '..ollllggllllo..',
      '...oppppppqqo...',
      '...opppooqqqo...',
      '...okkkookkko...',
      '...oooooooooo...',
    ]);
  });

  draw(scene, 'gun', 12, 5, (ctx) => {
    drawPixels(ctx, { o: '#1a1420', G: '#d5dae6', g: '#8d93a6', w: '#8a5a34' }, [
      '.ooooooooooo',
      'oGGGGGGGGGgo',
      'oggggggooooo',
      '.owwoo......',
      '.oooo.......',
    ]);
  });

  // The "E" key, shown over a door in reach.
  draw(scene, 'prompt', 9, 10, (ctx) => {
    drawPixels(ctx, { o: '#1a1420', w: '#f4ecd8', d: '#b0a48c' }, [
      '.ooooooo.',
      'owwwwwwwo',
      'owoooowwo',
      'owowwwwwo',
      'owooowwwo',
      'owowwwwwo',
      'owoooowwo',
      'owwwwwwwo',
      'odddddddo',
      '.ooooooo.',
    ]);
  });

  draw(scene, 'bullet', 5, 3, (ctx) => {
    drawPixels(ctx, { y: '#ffd75e', w: '#fff6d0' }, ['.yyy.', 'yywww', '.yyy.']);
  });
}

function draw(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
): void {
  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) throw new Error(`Could not create texture "${key}"`);
  paint(texture.getContext());
  texture.refresh();
}
