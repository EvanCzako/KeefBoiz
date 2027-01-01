import Phaser from 'phaser';
import type { Tile } from '../sim/world';
import type { PropKind } from '../sim/props';
import {
  drawPlayerSheet,
  drawVillagerSheet,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  PLAYER_LOOKS,
  POSE_COUNT,
  VIEWS,
  VILLAGER_LOOKS,
} from './characterArt';
import { RUG_ART } from './rugArt';
import { drawPixels } from './pixels';
import { addCharacterFrames } from './CharacterView';
import { villagerSheet } from './NpcView';
import { PROP_ART, PROP_DEBRIS_COLORS } from './propArt';
import { RUBBLE_ART } from './rubbleArt';
import { TREE_ART } from './treeArt';
import { WEAPON_ART } from './weaponArt';
import { drawTileset, paintDayTileset, PALETTE, TILESET_HEIGHT, TILESET_WIDTH, WALL_TILES } from './tileset';

// Placeholder art drawn in code. To use real art, load images under the same
// texture keys in GameScene.preload() and drop the matching code here.

export const PROP_KINDS = Object.keys(PROP_DEBRIS_COLORS) as PropKind[];

/** Rings around someone standing in water: small, then spreading out and breaking up. */
const RIPPLE_ART = [
  [
    '......................',
    '......bbbbbbbbbb......',
    '....bbddddddddddbb....',
    '....bddddddddddddb....',
    '....bbddddddddddbb....',
    '......bllllllllb......',
    '......................',
  ],
  [
    '......bbbb..bbbb......',
    '...bbb..........bbb...',
    '..b...dddddddddd...b..',
    '..b..dddddddddddd..b..',
    '..b...dddddddddd...b..',
    '...bbb..........bbb...',
    '......blll..lllb......',
  ],
  [
    '....bbb........bbb....',
    '.bb................bb.',
    'b.....dddddddddd.....b',
    '.....dddddddddddd.....',
    'b.....dddddddddd.....b',
    '.bb................bb.',
    '....bbb........bbb....',
  ],
];
export const RIPPLE_FRAMES = RIPPLE_ART.length;

export const playerSheet = (look: number) => `player-${look % PLAYER_LOOKS.length}`;

/** `lean` is -1, 0 or 1. Only trees, bushes and reeds have these. */
export const swayTexture = (key: string, lean: number) => (lean === 0 ? key : `${key}~${lean}`);

export const debrisKey = (source: Tile | PropKind) => `debris-${source}`;

export function createTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists('tiles')) return; // the scene restarts for each new map

  const tiles = draw(scene, 'tiles', TILESET_WIDTH, TILESET_HEIGHT, drawTileset);
  draw(scene, 'tiles-day', TILESET_WIDTH, TILESET_HEIGHT, (ctx) => paintDayTileset(ctx, tiles.getCanvas()));

  for (const { key, width, height, paint } of [...PROP_ART, ...TREE_ART, ...RUBBLE_ART, ...RUG_ART, ...WEAPON_ART]) draw(scene, key, width, height, paint);

  // Plants blowing a little to either side
  for (const { key, width, height } of [...PROP_ART, ...TREE_ART]) {
    if (!/^(tree|bush|reeds)-/.test(key)) continue;
    const upright = scene.textures.get(key).getSourceImage() as HTMLCanvasElement;
    for (const lean of [-1, 1]) {
      draw(scene, swayTexture(key, lean), width, height, (ctx) => {
        for (let y = 0; y < height; y++) {
          const up = 1 - y / height;
          const shift = up > 0.8 && height > 20 ? 2 : up > 0.5 ? 1 : 0;
          ctx.drawImage(upright, 0, y, width, 1, shift * lean, y, width, 1);
        }
      });
    }
  }

  // A single white pixel, for Ambience to stretch and tint
  draw(scene, 'mote', 1, 1, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 1, 1);
  });

  const drawDebris = (source: Tile | PropKind, color: string) =>
    draw(scene, debrisKey(source), 2, 2, (ctx) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 2, 2);
    });
  // Doors come in several colours, so theirs is white, to be tinted.
  for (const tile of WALL_TILES) drawDebris(tile, tile in PALETTE ? PALETTE[tile as keyof typeof PALETTE].light : '#ffffff');
  for (const kind of PROP_KINDS) drawDebris(kind, PROP_DEBRIS_COLORS[kind]);

  const drawSheet = (key: string, paint: (ctx: CanvasRenderingContext2D) => void) =>
    addCharacterFrames(draw(scene, key, FRAME_WIDTH * POSE_COUNT, FRAME_HEIGHT * VIEWS.length, paint));
  PLAYER_LOOKS.forEach((_, look) => drawSheet(playerSheet(look), (ctx) => drawPlayerSheet(ctx, look)));
  VILLAGER_LOOKS.forEach((_, look) => drawSheet(villagerSheet(look), (ctx) => drawVillagerSheet(ctx, look)));

  RIPPLE_ART.forEach((rows, i) =>
    draw(scene, `ripple-${i}`, rows[0].length, rows.length, (ctx) =>
      drawPixels(ctx, { l: '#a9dcea', b: '#6fb3cc', d: '#1a415d' }, rows),
    ),
  );

  draw(scene, 'snore', 5, 5, (ctx) => drawPixels(ctx, { w: '#dfe8ff' }, ['wwwww', '...w.', '..w..', '.w...', 'wwwww']));

  draw(scene, 'star', 5, 5, (ctx) => drawPixels(ctx, { y: '#ffe08a', w: '#fffbe0' }, ['..y..', '.ywy.', 'ywwwy', '.ywy.', '..y..']));
  draw(scene, 'bubble', 5, 5, (ctx) => drawPixels(ctx, { b: '#a9dcea', w: '#ffffff' }, ['.bbb.', 'bw..b', 'b...b', 'b...b', '.bbb.']));
  for (const [i, note] of NOTES.entries()) draw(scene, `note-${i}`, 6, 7, (ctx) => drawPixels(ctx, { w: '#ffffff' }, note));
  WATER_PUDDLES.forEach((_, i) => draw(scene, `waterPuddle-${i}`, 22, 14, (ctx) => drawWaterPuddle(ctx, i)));

  // The "E" key, shown by things in reach that it works on.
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
}

const NOTES = [
  ['..w...', '..ww..', '..w.w.', '..w...', 'www...', 'www...', '.w....'],
  ['.wwwww', '.w...w', '.w...w', '.w...w', 'ww..ww', 'ww..ww', '......'],
];
const WATER_PUDDLES = [0, 1, 2];

/** From broken plumbing. An uneven oval. */
function drawWaterPuddle(ctx: CanvasRenderingContext2D, variant: number): void {
  const isWet = (x: number, y: number) => {
    const [dx, dy] = [(x + 0.5 - 11) / 11, (y + 0.5 - 7) / 7];
    const angle = Math.atan2(dy, dx);
    return Math.hypot(dx, dy) < 0.88 + 0.1 * Math.sin(3 * angle + variant * 2) + 0.05 * Math.sin(5 * angle);
  };
  for (let y = 0; y < 14; y++) {
    for (let x = 0; x < 22; x++) {
      if (!isWet(x, y)) continue;
      ctx.fillStyle = !isWet(x, y - 1) ? '#8fd0e4' : !isWet(x, y + 1) ? '#35708f' : '#4f97b5';
      ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.fillStyle = '#c9eef6';
  ctx.fillRect(6 + variant, 4, 4, 1);
  ctx.fillRect(13 - variant, 8, 3, 1);
}

function draw(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
): Phaser.Textures.CanvasTexture {
  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) throw new Error(`Could not create texture "${key}"`);
  paint(texture.getContext());
  texture.refresh();
  return texture;
}
