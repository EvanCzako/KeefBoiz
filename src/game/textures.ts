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
import { drawPixels } from './pixels';
import { addCharacterFrames } from './CharacterView';
import { villagerSheet } from './NpcView';
import { PROP_ART, PROP_DEBRIS_COLORS } from './propArt';
import { RUBBLE_ART } from './rubbleArt';
import { TREE_ART } from './treeArt';
import { WEAPON_ART } from './weaponArt';
import { drawTileset, PALETTE, TILESET_HEIGHT, TILESET_WIDTH, WALL_TILES } from './tileset';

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

export const debrisKey = (source: Tile | PropKind) => `debris-${source}`;

export function createTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists('tiles')) return; // the scene restarts for each new map

  draw(scene, 'tiles', TILESET_WIDTH, TILESET_HEIGHT, drawTileset);

  for (const { key, width, height, paint } of [...PROP_ART, ...TREE_ART, ...RUBBLE_ART, ...WEAPON_ART]) draw(scene, key, width, height, paint);

  const drawDebris = (source: Tile | PropKind, color: string) =>
    draw(scene, debrisKey(source), 2, 2, (ctx) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 2, 2);
    });
  for (const tile of WALL_TILES) drawDebris(tile, PALETTE[tile].light);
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
