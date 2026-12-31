import { createRng } from '../sim/rng';
import { isLamp, type Facing, type Prop, type PropKind } from '../sim/props';
import { drawPixels } from './pixels';
import { deadTreeTexture, drawLeaves, treeTexture } from './treeArt';

const OUTLINE = '#0f0b14';
const BUSH_VARIANTS = 4;
const CAN_COLORS = [
  { L: '#b4bac6', l: '#8e94a3', g: '#777d8d', k: '#5b6070', d: '#4a4e5d' }, // steel
  { L: '#7fae8a', l: '#5b8a69', g: '#4a7557', k: '#375a43', d: '#2d4a38' }, // green
];

const TABLE_VARIANTS = 3;

export const lampTexture = (kind: PropKind, on: boolean) => `${kind}-${on ? 'on' : 'off'}`;
const chairTexture = (facing: Facing) => `chair-${facing}`;
export const CAMPFIRE_FRAMES = 4;
export const campfireTexture = (frame: number) => `campfire-${frame % CAMPFIRE_FRAMES}`;

export const PROP_DEBRIS_COLORS: Record<PropKind, string> = {
  trashCan: '#a3a9b6',
  lamp: '#ffe08a',
  bush: '#5f9a4c',
  crate: '#c08d54',
  well: '#959bb0',
  campfire: '#ff9a3c',
  table: '#c08550',
  chair: '#b5793f',
  floorLamp: '#f3d9a0',
  tree: '#8a6542',
  deadTree: '#8c8078',
};

/** The texture for a prop, given a random number that picks among its looks. */
export function propTexture({ kind, facing }: Prop, random: number): string {
  if (isLamp(kind)) return lampTexture(kind, true);
  if (kind === 'table') return `table-${random % TABLE_VARIANTS}`;
  if (kind === 'chair') return chairTexture(facing);
  if (kind === 'tree') return treeTexture(random);
  if (kind === 'deadTree') return deadTreeTexture(random);
  if (kind === 'bush') return `bush-${random % BUSH_VARIANTS}`;
  if (kind === 'campfire') return campfireTexture(0);
  if (kind === 'crate' || kind === 'well') return kind;
  return `trashCan-${random % CAN_COLORS.length}`;
}

interface Art {
  key: string;
  width: number;
  height: number;
  paint: (ctx: CanvasRenderingContext2D) => void;
}

export const PROP_ART: Art[] = [
  ...[true, false].flatMap((on): Art[] => [
    { key: lampTexture('lamp', on), width: 12, height: 40, paint: (ctx) => drawLamp(ctx, on) },
    { key: lampTexture('floorLamp', on), width: 12, height: 26, paint: (ctx) => drawFloorLamp(ctx, on) },
  ]),
  ...Array.from({ length: TABLE_VARIANTS }, (_, i) => ({
    key: `table-${i}`,
    width: 16,
    height: 16,
    paint: (ctx: CanvasRenderingContext2D) => drawTable(ctx, i),
  })),
  ...(['up', 'down', 'left', 'right'] as const).map((facing) => ({
    key: chairTexture(facing),
    width: 14,
    height: 16,
    paint: (ctx: CanvasRenderingContext2D) => drawChair(ctx, facing),
  })),
  { key: 'crate', width: 14, height: 16, paint: drawCrate },
  { key: 'well', width: 18, height: 26, paint: drawWell },
  ...Array.from({ length: CAMPFIRE_FRAMES }, (_, i) => ({
    key: campfireTexture(i),
    width: 14,
    height: 18,
    paint: (ctx: CanvasRenderingContext2D) => drawCampfire(ctx, i),
  })),
  { key: 'light-pool', width: 112, height: 80, paint: (ctx) => drawLight(ctx, 112, 80, 0.3) },
  // White, to be tinted. For lighting up the darkness, where the other two add colour on top.
  { key: 'glow', width: 192, height: 144, paint: (ctx) => drawLight(ctx, 192, 144, 1, 12, '255, 255, 255') },
  { key: 'light-halo', width: 30, height: 30, paint: (ctx) => drawLight(ctx, 30, 30, 0.45) },
  ...CAN_COLORS.map((colors, i) => ({
    key: `trashCan-${i}`,
    width: 14,
    height: 16,
    paint: (ctx: CanvasRenderingContext2D) => drawTrashCan(ctx, colors),
  })),
  ...Array.from({ length: BUSH_VARIANTS }, (_, i) => ({
    key: `bush-${i}`,
    width: 20,
    height: 16,
    paint: (ctx: CanvasRenderingContext2D) => drawBush(ctx, i),
  })),
];

function drawTrashCan(ctx: CanvasRenderingContext2D, colors: Record<string, string>): void {
  drawPixels(ctx, { ...colors, o: OUTLINE }, [
    '.....oooo.....',
    '..oooLLLLooo..',
    '.oLLLLllllddo.',
    '.oooooooooooo.',
    '..oLggkggkdo..',
    '..oLggkggkdo..',
    '..oLggkggkdo..',
    '..oLLLLgggdo..',
    '..okkkkkkkdo..',
    '..oLggkggkdo..',
    '..oLggkggkdo..',
    '..oLLLLgggdo..',
    '..okkkkkkkdo..',
    '..oLggkggkdo..',
    '..oddddddddo..',
    '...oooooooo...',
  ]);
}

function drawCrate(ctx: CanvasRenderingContext2D): void {
  drawPixels(ctx, { o: OUTLINE, L: '#d9a566', l: '#b9834b', d: '#8a5c33', k: '#6b4527' }, [
    '.oooooooooooo.',
    'oLLLLLLLLLLLLo',
    'oLlllllllllldo',
    'oLlddddddddldo',
    'oLlllllllllldo',
    'oddddddddddddo',
    'oooooooooooooo',
    'oLllLllllLlldo',
    'oLllkLlllkLldo',
    'oLllkkLllkkldo',
    'odddddddddddko',
    'oLllkkLllkkldo',
    'oLllkLlllkLldo',
    'oLllLllllLlldo',
    'odddkkkkkkkkko',
    '.oooooooooooo.',
  ]);
}

function drawWell(ctx: CanvasRenderingContext2D): void {
  const colors = {
    o: OUTLINE,
    R: '#c0614f', // roof: light, main, shaded
    r: '#96433b',
    n: '#6d2f2e',
    w: '#8a5c33', // posts
    v: '#5f3e25',
    L: '#a2a8bd', // stone: light, main, shaded
    l: '#73788c',
    d: '#4d5165',
    b: '#1d4a68', // water
    c: '#6fb3cc',
    y: '#d8c08a', // rope
  };
  drawPixels(ctx, colors, [
    '.....oooooooo.....',
    '...ooRRRRRRrroo...',
    '..oRRRRRRrrrrrno..',
    '.oRRRRRrrrrrrrnno.',
    'oRRRRrrrrrrrrrnnno',
    'onnnnnnnnnnnnnnnno',
    'oooooooooooooooooo',
    '..owo...yy...ovo..',
    '..owo...yy...ovo..',
    '..owo...yy...ovo..',
    '..owo...yy...ovo..',
    '..owooooyyoooovo..',
    '.oLwLLLoyyoLLLvLo.',
    'oLLoooooyyoooooldo',
    'oLobbbbbyybbbbbodo',
    'oLobccbbyybbccbodo',
    'oLLobbbbbbbbbboldo',
    'olLLoooooooooolldo',
    'oLLLLlLLLLllLLlldo',
    'oolllollllollllddo',
    'oLLollLLLollLLodlo',
    'oLlollLllollLlodlo',
    'ollollllldlldloddo',
    '.ollldollldollldo.',
    '..oddddddddddddo..',
    '...oooooooooooo...',
  ]);
}

function drawCampfire(ctx: CanvasRenderingContext2D, frame: number): void {
  const fill = (color: string, x: number, y: number, width = 1, height = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  // A ring of stones with crossed logs
  fill(OUTLINE, 1, 11, 12, 6);
  fill(OUTLINE, 3, 10, 8, 8);
  fill('#2a1a18', 3, 12, 8, 3);
  for (const [x, y] of [[2, 12], [2, 14], [4, 15], [7, 15], [10, 14], [10, 12]]) {
    fill('#73788c', x, y, 2, 2);
    fill('#a2a8bd', x, y);
  }
  fill('#6b4527', 4, 13, 6, 1);
  fill('#8a5c33', 5, 12, 4, 1);

  // Flames: columns whose heights change each frame
  const heights = [
    [2, 5, 8, 10, 7, 4],
    [4, 6, 10, 8, 6, 2],
    [3, 7, 9, 11, 5, 3],
    [2, 6, 11, 9, 8, 4],
  ][frame % CAMPFIRE_FRAMES];
  heights.forEach((height, i) => {
    const x = 4 + i;
    fill('#e2542f', x, 13 - height, 1, height);
    fill('#ff9a3c', x, 13 - Math.floor(height * 0.75), 1, Math.floor(height * 0.75));
    fill('#ffe58a', x, 13 - Math.floor(height * 0.4), 1, Math.floor(height * 0.4));
  });
}

function drawLamp(ctx: CanvasRenderingContext2D, on: boolean): void {
  const fill = (color: string, x: number, y: number, width: number, height: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  const [metal, light, dark] = ['#4b5566', '#76839a', '#343c4a'];

  // Post and stepped base
  fill(OUTLINE, 4, 11, 4, 26);
  fill(light, 5, 11, 1, 25);
  fill(metal, 6, 11, 1, 25);
  fill(OUTLINE, 3, 20, 6, 3);
  fill(light, 4, 21, 2, 1);
  fill(metal, 6, 21, 2, 1);
  fill(OUTLINE, 2, 33, 8, 7);
  fill(OUTLINE, 1, 36, 10, 3);
  fill(metal, 3, 34, 6, 2);
  fill(light, 3, 34, 2, 2);
  fill(dark, 2, 37, 8, 1);

  // Lantern
  fill(OUTLINE, 4, 0, 4, 2);
  fill(metal, 5, 0, 2, 1);
  fill(OUTLINE, 1, 1, 10, 3);
  fill(metal, 2, 2, 8, 1);
  fill(light, 2, 2, 3, 1);
  fill(OUTLINE, 2, 4, 8, 7);
  fill(on ? '#ffd76a' : '#4f5560', 3, 4, 6, 6);
  fill(on ? '#fffbe0' : '#6b7280', 4, 5, 3, 3);
  fill(dark, 3, 10, 6, 1);
}

function drawFloorLamp(ctx: CanvasRenderingContext2D, on: boolean): void {
  const colors = {
    o: OUTLINE,
    L: on ? '#fff3c4' : '#a3957c', // shade: light, main, shaded
    l: on ? '#ffd98a' : '#857861',
    d: on ? '#e0a95c' : '#675c4b',
    m: '#a98a52', // brass
    k: '#6f5733',
  };
  drawPixels(ctx, colors, [
    '...oooooo...',
    '..oLLllldo..',
    '..oLLllldo..',
    '.oLLLlllddo.',
    '.oLLLllllddo',
    'oLLLLllllddo',
    'oLLLlllldddo',
    'oooooooooooo',
    ...Array.from({ length: 13 }, () => '....omko....'),
    '...oomkoo...',
    '..ommmmkko..',
    '.ommmmkkkko.',
    '.okkkkkkkko.',
    '..oooooooo..',
  ]);
}

const FURNITURE = { o: OUTLINE, L: '#d69a5e', l: '#b5793f', d: '#8a5730', k: '#643d23' };

function drawTable(ctx: CanvasRenderingContext2D, variant: number): void {
  drawPixels(ctx, FURNITURE, [
    '.oooooooooooooo.',
    'oLLLLLLLLLLLLLLo',
    'oLlllllllllllldo',
    'oLlllllllllllldo',
    'oLddddllllddlldo',
    'oLlllllllllllldo',
    'oLlllllllllllldo',
    'oLllldddddlllldo',
    'oLlllllllllllldo',
    'oddddddddddddddo',
    'okkkkkkkkkkkkkko',
    'oooooooooooooooo',
    'oldo........oldo',
    'oldo........oldo',
    'oldo........oldo',
    '.oo..........oo.',
  ]);
  if (variant === 1) {
    // A plate of food and a mug
    drawPixels(ctx, { w: '#e8e4da', s: '#b9b3a8', f: '#c8553d', g: '#6da04f', b: '#5f8fc4', c: '#3c2a20' }, [
      '..wwww....',
      '.wwffww.bb',
      '.wfggfw.cb',
      '.swwwws.bb',
      '..ssss....',
    ], 2, 3);
  } else if (variant === 2) {
    // An open book
    drawPixels(ctx, { w: '#efe7d2', s: '#a89f8a', r: '#8c3b46' }, [
      'rwwwrwwwr',
      'rwsswsswr',
      'rwwwrwwwr',
      'rwsswswwr',
      'rrrrrrrrr',
    ], 3, 3);
  }
}

/** Facing away shows the back of the backrest; facing the viewer shows the seat. */
function drawChair(ctx: CanvasRenderingContext2D, facing: Facing): void {
  const front = [
    '.oooooooooooo.',
    'oLLLLLLLLLLLdo',
    'oLoooooooooodo',
    'oLlllllllllldo',
    'oLoooooooooodo',
    'oLlllllllllldo',
    'oooooooooooooo',
    'oLLLLLLLLLLLdo',
    'oLlllllllllldo',
    'oLlllllllllldo',
    'oddddddddddddo',
    'oooooooooooooo',
    'oldo......oldo',
    'oldo......oldo',
    'oldo......oldo',
    '.oo........oo.',
  ];
  // Low enough to show the head of whoever is sitting here.
  const back = [
    '..............',
    '..............',
    '..............',
    '..............',
    '..............',
    '.oooooooooooo.',
    'oLLLLLLLLLLLdo',
    'oLoooooooooodo',
    'oLlllllllllldo',
    'oddddddddddddo',
    'okkkkkkkkkkkko',
    'oooooooooooooo',
    'oldo......oldo',
    'oldo......oldo',
    'oldo......oldo',
    '.oo........oo.',
  ];
  // The backrest is on the left, so whoever sits here looks right.
  const right = [
    '.oo...........',
    'oLdo..........',
    'oLdo..........',
    'oLdo..........',
    'oLdo..........',
    'oLdo..........',
    'oLdoooooooooo.',
    'oLdLLLLLLLLLdo',
    'oLdllllllllldo',
    'oLdllllllllldo',
    'oddddddddddddo',
    'oooooooooooooo',
    'oldo......oldo',
    'oldo......oldo',
    'oldo......oldo',
    '.oo........oo.',
  ];
  const left = right.map((row) => [...row].reverse().join(''));
  drawPixels(ctx, FURNITURE, { up: back, down: front, left, right }[facing]);
}

/** A soft ellipse in chunky bands with dithered joins, to be blended additively. */
function drawLight(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strength: number,
  bands = 5,
  color = '255, 196, 104',
): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.hypot((x + 0.5) / width - 0.5, (y + 0.5) / height - 0.5) * 2;
      const dither = (x + y) % 2 === 0 ? 0.25 : -0.25;
      const level = Math.min(bands, Math.floor((1 - distance) * bands + 0.5 + dither));
      if (level <= 0) continue;
      ctx.fillStyle = `rgba(${color}, ${(level / bands) * strength})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawBush(ctx: CanvasRenderingContext2D, variant: number): void {
  const rng = createRng(variant + 300);
  const [width, height] = [20, 16];
  const clumps = [
    { x: 5.5, y: 10, r: 4.5 },
    { x: 14, y: 10, r: 4.7 },
    { x: 10, y: 11, r: 4 },
    { x: 8 + rng() * 4, y: 6, r: 4.6 + rng() * 0.8 },
  ];
  drawLeaves(ctx, rng, clumps, ['#7fb85c', '#4f8a43', '#3a6b3a', '#2a4f31'], width, height);
  if (variant === 0) {
    for (const [x, y] of [[5, 9], [10, 5], [14, 11], [9, 12], [15, 8]]) {
      ctx.fillStyle = '#e0524a'; // berries
      ctx.fillRect(x, y, 1, 1);
    }
  }
}
