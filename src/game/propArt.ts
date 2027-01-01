import { createRng } from '../sim/rng';
import { isFence, isLamp, type Facing, type Prop, type PropKind } from '../sim/props';
import { drawPixels } from './pixels';
import { COMPUTER_LOOKS, FARM_ART, farmTexture, fenceTexture, RACK_LOOKS } from './farmArt';
import { deadTreeTexture, drawLeaves, treeTexture } from './treeArt';

const OUTLINE = '#0f0b14';
const BUSH_VARIANTS = 4;
const CAN_COLORS = [
  { L: '#b4bac6', l: '#8e94a3', g: '#777d8d', k: '#5b6070', d: '#4a4e5d' }, // steel
  { L: '#7fae8a', l: '#5b8a69', g: '#4a7557', k: '#375a43', d: '#2d4a38' }, // green
];

export const BLANKETS = [
  { L: '#d8685e', l: '#b34a48', d: '#8a3539' }, // red
  { L: '#6f98d0', l: '#4d74ad', d: '#385788' }, // blue
  { L: '#7fae7a', l: '#5b8a5e', d: '#426a49' }, // green
];
const BOULDER_VARIANTS = 4;
const STUMP_VARIANTS = 2;
const LOG_VARIANTS = 2;
const MUSHROOM_VARIANTS = 3;
const REED_VARIANTS = 3;
const LILY_VARIANTS = 4;

const TABLE_VARIANTS = 3;

const WARDROBE_WOODS = [
  { L: '#a8703f', l: '#87532e', d: '#673c22', k: '#4a2a1a', h: '#e8c477' }, // warm brown
  { L: '#8b7f78', l: '#6b605b', d: '#504743', k: '#3a3331', h: '#c9ced8' }, // ashen
];

/** For lamps switched on or off, and fridges open or closed. */
export const switchTexture = (kind: PropKind, on: boolean, facing: Facing = 'down') =>
  `${kind}-${kind === 'sconce' ? `${facing}-` : ''}${on ? 'on' : 'off'}`;
const TV_PICTURES = 3;
export const tvTexture = (picture: number) => `tv-on-${picture % TV_PICTURES}`;
const chairTexture = (facing: Facing) => `chair-${facing}`;
export const CAMPFIRE_FRAMES = 4;
export const campfireTexture = (frame: number) => `campfire-${frame % CAMPFIRE_FRAMES}`;

/** `size` is 0 at first, then 1 as the barrel gets close to exploding. */
export const barrelFlameTexture = (size: number, frame: number) => `barrelFlame-${size}-${frame % CAMPFIRE_FRAMES}`;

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
  wardrobe: '#87532e',
  fridge: '#dfe9ee',
  sconce: '#ffe08a',
  barrel: '#d9503f',
  bed: '#f0ece0',
  bedFoot: '#f0ece0',
  bath: '#e6eef2',
  bathFoot: '#e6eef2',
  toilet: '#e6eef2',
  tv: '#a9d8ee',
  radio: '#c8604f',
  outhouse: '#a68a64',
  benchLeft: '#b98150',
  benchRight: '#b98150',
  benchTop: '#b98150',
  benchBottom: '#b98150',
  boulder: '#8b90a5',
  stump: '#b98d5c',
  log: '#8a6542',
  mushroom: '#7fe0d8',
  reeds: '#7a9a4e',
  lilyPad: '#5fa05a',
  serverRack: '#4fd8e8',
  mainframe: '#d8d3bd',
  computer: '#a9e2fb',
  coolingUnit: '#c6d2da',
  satelliteDish: '#eef4f6',
  fenceAcross: '#a9b4bf',
  fenceDown: '#a9b4bf',
  fenceCorner: '#a9b4bf',
  tree: '#8a6542',
  deadTree: '#8c8078',
};

/** The texture for a prop, given a random number that picks among its looks. */
export function propTexture({ kind, facing }: Prop, random: number): string {
  if (isLamp(kind)) return switchTexture(kind, true, facing);
  if (kind === 'bed' || kind === 'bedFoot') return `${kind}-${random % BLANKETS.length}`;
  if (kind === 'benchLeft' || kind === 'benchRight') return `${kind}-${facing === 'up' ? 'up' : 'down'}`;
  if (kind === 'benchTop' || kind === 'benchBottom') return `${kind}-${facing === 'left' ? 'left' : 'right'}`;
  if (kind === 'boulder') return `boulder-${random % BOULDER_VARIANTS}`;
  if (kind === 'stump') return `stump-${random % STUMP_VARIANTS}`;
  if (kind === 'log') return `log-${random % LOG_VARIANTS}`;
  if (kind === 'mushroom') return `mushroom-${random % MUSHROOM_VARIANTS}`;
  if (kind === 'reeds') return `reeds-${random % REED_VARIANTS}`;
  if (kind === 'lilyPad') return `lilyPad-${random % LILY_VARIANTS}`;
  if (kind === 'fridge' || kind === 'outhouse' || kind === 'tv' || kind === 'radio') return switchTexture(kind, false);
  if (kind === 'wardrobe') return `wardrobe-${random % WARDROBE_WOODS.length}`;
  if (kind === 'table') return `table-${random % TABLE_VARIANTS}`;
  if (kind === 'chair') return chairTexture(facing);
  if (kind === 'tree') return treeTexture(random);
  if (kind === 'deadTree') return deadTreeTexture(random);
  if (kind === 'bush') return `bush-${random % BUSH_VARIANTS}`;
  if (kind === 'campfire') return campfireTexture(0);
  if (kind === 'bath' || kind === 'bathFoot' || kind === 'toilet') return kind;
  if (kind === 'serverRack') return farmTexture(kind, random % RACK_LOOKS);
  if (kind === 'computer') return farmTexture(kind, random % COMPUTER_LOOKS);
  if (kind === 'mainframe' || kind === 'coolingUnit') return farmTexture(kind, 0);
  if (kind === 'satelliteDish') return kind;
  if (isFence(kind)) return fenceTexture(random);
  if (kind === 'crate' || kind === 'well' || kind === 'barrel') return kind;
  return `trashCan-${random % CAN_COLORS.length}`;
}

interface Art {
  key: string;
  width: number;
  height: number;
  paint: (ctx: CanvasRenderingContext2D) => void;
}

const SIDE_BENCH_TOP = 22; // height of the far half of a side-on bench, which the near half carries on from

export const PROP_ART: Art[] = [
  ...FARM_ART,
  ...[true, false].flatMap((on): Art[] => [
    { key: switchTexture('lamp', on), width: 12, height: 40, paint: (ctx) => drawLamp(ctx, on) },
    { key: switchTexture('floorLamp', on), width: 12, height: 26, paint: (ctx) => drawFloorLamp(ctx, on) },
    { key: switchTexture('fridge', on), width: 28, height: 25, paint: (ctx) => drawFridge(ctx, on) },
    ...(['down', 'left', 'right'] as const).map((facing) => ({
      key: switchTexture('sconce', on, facing),
      width: 10,
      height: 11,
      paint: (ctx: CanvasRenderingContext2D) => drawSconce(ctx, on, facing),
    })),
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
  ...WARDROBE_WOODS.map((colors, i) => ({
    key: `wardrobe-${i}`,
    width: 16,
    height: 25,
    paint: (ctx: CanvasRenderingContext2D) => drawWardrobe(ctx, colors),
  })),
  ...BLANKETS.flatMap((blanket, i): Art[] => [
    { key: `bed-${i}`, width: 16, height: 24, paint: drawBedHead },
    { key: `bedFoot-${i}`, width: 16, height: 20, paint: (ctx) => drawBedFoot(ctx, blanket) },
  ]),
  ...[false, true].map((open): Art => ({ key: switchTexture('outhouse', open), width: 28, height: 32, paint: (ctx) => drawOuthouse(ctx, open) })),
  ...(['down', 'up'] as const).flatMap((facing) =>
    (['benchLeft', 'benchRight'] as const).map((kind): Art => ({
      key: `${kind}-${facing}`,
      width: 16,
      height: 17,
      paint: (ctx) => drawBenchHalf(ctx, facing, kind === 'benchRight'),
    })),
  ),
  ...(['left', 'right'] as const).flatMap((facing): Art[] => [
    { key: `benchTop-${facing}`, width: 14, height: SIDE_BENCH_TOP, paint: (ctx) => drawSideBench(ctx, facing, 0) },
    { key: `benchBottom-${facing}`, width: 14, height: 16, paint: (ctx) => drawSideBench(ctx, facing, SIDE_BENCH_TOP) },
  ]),
  ...variants('boulder', BOULDER_VARIANTS, 18, 15, drawBoulder),
  ...variants('stump', STUMP_VARIANTS, 16, 13, drawStump),
  ...variants('log', LOG_VARIANTS, 18, 12, drawLog),
  ...variants('mushroom', MUSHROOM_VARIANTS, 13, 11, drawMushrooms),
  ...variants('reeds', REED_VARIANTS, 14, 19, drawReeds),
  ...variants('lilyPad', LILY_VARIANTS, 15, 10, drawLilyPads),
  { key: 'spore-pool', width: 44, height: 32, paint: (ctx) => drawLight(ctx, 44, 32, 0.28, 5, '90, 215, 205') },
  { key: 'spore-halo', width: 18, height: 18, paint: (ctx) => drawLight(ctx, 18, 18, 0.4, 5, '120, 240, 225') },
  { key: 'bath', width: 16, height: 21, paint: drawBath },
  { key: 'bathFoot', width: 16, height: 20, paint: drawBathFoot },
  { key: 'toilet', width: 12, height: 18, paint: drawToilet },
  { key: switchTexture('tv', false), width: 16, height: 22, paint: (ctx) => drawTv(ctx) },
  ...Array.from({ length: TV_PICTURES }, (_, i): Art => ({ key: tvTexture(i), width: 16, height: 22, paint: (ctx) => drawTv(ctx, i) })),
  ...[false, true].map((on): Art => ({ key: switchTexture('radio', on), width: 14, height: 21, paint: (ctx) => drawRadio(ctx, on) })),
  { key: 'crate', width: 14, height: 16, paint: drawCrate },
  { key: 'barrel', width: 14, height: 18, paint: drawBarrel },
  { key: 'well', width: 18, height: 26, paint: drawWell },
  ...Array.from({ length: CAMPFIRE_FRAMES }, (_, i) => ({
    key: campfireTexture(i),
    width: 14,
    height: 18,
    paint: (ctx: CanvasRenderingContext2D) => drawCampfire(ctx, i),
  })),
  ...[0, 1].flatMap((size) =>
    Array.from({ length: CAMPFIRE_FRAMES }, (_, i) => ({
      key: barrelFlameTexture(size, i),
      width: 8,
      height: 13,
      paint: (ctx: CanvasRenderingContext2D) => drawBarrelFlame(ctx, size, i),
    })),
  ),
  { key: 'light-pool', width: 112, height: 80, paint: (ctx) => drawLight(ctx, 112, 80, 0.3) },
  // White, to be tinted. For lighting up the darkness, where the other two add colour on top.
  { key: 'glow', width: 192, height: 144, paint: (ctx) => drawLight(ctx, 192, 144, 1, 12, '255, 255, 255') },
  { key: 'light-halo', width: 30, height: 30, paint: (ctx) => drawLight(ctx, 30, 30, 0.45) },
  { key: 'cold-halo', width: 30, height: 30, paint: (ctx) => drawLight(ctx, 30, 30, 0.1, 5, '90, 190, 255') },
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

function variants(
  name: string,
  count: number,
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D, variant: number) => void,
): Art[] {
  return Array.from({ length: count }, (_, i) => ({ key: `${name}-${i}`, width, height, paint: (ctx) => paint(ctx, i) }));
}

/** The headboard, against the wall, with a pillow and the top of the sheet. */
function drawBedHead(ctx: CanvasRenderingContext2D): void {
  drawPixels(ctx, { ...FURNITURE, w: '#f6f2e8', s: '#d6d0c4', e: '#b4ada2' }, [
    '.oooooooooooooo.',
    'oLLLLLLLLLLLLLLo',
    'oLlllllllllllldo',
    'oLlkkkkkkkkkkldo',
    'oLlklllllllldldo',
    'oLlklllllllldldo',
    'oLlddddddddddldo',
    'oddddddddddddddo',
    'oooooooooooooooo',
    'owwwwwwwwwwwwwso',
    'oweeeeeeeeeeeeso',
    'oewwwwwwwwwwwweo',
    'oewwwwwwwwwwwseo',
    'oewwwwwwwwwwwseo',
    'oewwwwwwwwwwwseo',
    'oewwwwwwwwwwwseo',
    'oesssssssssssseo',
    'oweeeeeeeeeeeeso',
    'owwwwwwwwwwwwwso',
    'owwwwwwwwwwwwwso',
    'owwwwwwwwwwwwwso',
    'owwwwwwwwwwwwwso',
    'owwwwwwwwwwwwwso',
    'owwwwwwwwwwwwwso',
  ]);
}

/** The blanket, turned down at the top, and the footboard. */
function drawBedFoot(ctx: CanvasRenderingContext2D, blanket: { L: string; l: string; d: string }): void {
  drawPixels(ctx, { ...blanket, o: OUTLINE, w: '#f6f2e8', s: '#d6d0c4', T: FURNITURE.L, t: FURNITURE.l, k: FURNITURE.d }, [
    'owwwwwwwwwwwwwwo',
    'owwwwwwwwwwwwwso',
    'osssssssssssssso',
    'oddddddddddddddo',
    'oLLLLLLLLLLLLldo',
    'oLlllllllllllldo',
    'oLlldllllldllldo',
    'oLlllllllllllldo',
    'oLllllldlllllldo',
    'oLlllllllllllldo',
    'oLlldllllldllldo',
    'oLlllllllllllldo',
    'oLllllldlllllldo',
    'oddddddddddddddo',
    'oooooooooooooooo',
    'oTTTTTTTTTTTTTTo',
    'oTttttttttttttko',
    'okkkkkkkkkkkkkko',
    'oooooooooooooooo',
    '.oo..........oo.',
  ]);
}

const PORCELAIN = {
  o: OUTLINE,
  L: '#fbfdfd', // light, main, shaded, inside
  l: '#dbe5ea',
  d: '#a9bac4',
  k: '#7b8d99',
  w: '#5fa9c8', // water: main, light
  W: '#8fd0e4',
  f: '#f4fbff', // foam
  F: '#cfe6f0',
  y: '#d3b67a', // brass
  Y: '#8f7443',
};

/** The end they lean back against. */
function drawBath(ctx: CanvasRenderingContext2D): void {
  drawPixels(ctx, PORCELAIN, [
    '...oooooooooo...',
    '.ooLLLLLLLLLLoo.',
    'oLLLLLLLLLLLLLlo',
    'oLlddddddddddllo',
    'oLdkkkkkkkkkkdlo',
    'oLdkddddddddkdlo',
    'oLdkddddddddkdlo',
    'oLdWWWWWWWWWWdlo',
    'oLdwwwwwwwwwwdlo',
    'oLdwwffwwwwwwdlo',
    'oLdwfFFfwwwwwdlo',
    'oLdwwwwwwwwwwdlo',
    'oLdwwwwwwwWWwdlo',
    'oLdwwwwwwwwwwdlo',
    'oLdWWwwwwwwwwdlo',
    'oLdwwwwwwffwwdlo',
    'oLdwwwwwfFFfwdlo',
    'oLdwwwwwwwwwwdlo',
    'oLdwwwwwwwwwwdlo',
    'oLdwwwwwwwwwwdlo',
    'oLdwwwwwwwwwwdlo',
  ]);
}

/** Foam, which covers whoever is in it, then the taps and the outside of the tub. */
function drawBathFoot(ctx: CanvasRenderingContext2D): void {
  drawPixels(ctx, PORCELAIN, [
    'oLdwffwwfffwwdlo',
    'oLdfffffffffFdlo',
    'oLdfFfffFffffdlo',
    'oLdffffFffFffdlo',
    'oLdFfFfffffFwdlo',
    'oLdwFwwFfFwwwdlo',
    'oLdwwwwwwwwwwdlo',
    'oLdwwWWwwwwwwdlo',
    'oLdwwwwyywwwwdlo',
    'oLlddYyyyyYddllo',
    'oLLLLLYyyYLLLLlo',
    'oLLLLLLLLLLLLLlo',
    'oooooooooooooooo',
    'ollllllllllllldo',
    'olllllllllllllko',
    'oddddddddddddkko',
    '.okkkkkkkkkkkko.',
    '.oyoooooooooyoo.',
    '.oYo.......oYo..',
    '..o.........o...',
  ]);
}

function drawToilet(ctx: CanvasRenderingContext2D): void {
  drawPixels(ctx, PORCELAIN, [
    '.oooooooooo.',
    'oLLLLLLLLLlo',
    'oddddddddddo',
    'oLlllllllydo',
    'oLllllllllko',
    'oLllllllllko',
    'oddddddddkko',
    '.oooooooooo.',
    '.oLLLLLLLlo.',
    'oLLkkkkkkLlo',
    'oLkkwwwwkklo',
    'oLkwWWwwwklo',
    'oLLkkwwkkLlo',
    'odLLLLLLLldo',
    '.oddddddddo.',
    '..olllldko..',
    '..oddddkko..',
    '..oooooooo..',
  ]);
}

/** Switched off unless given one of the pictures to show. */
function drawTv(ctx: CanvasRenderingContext2D, picture?: number): void {
  const colors = { ...FURNITURE, g: '#59656f', y: '#d3b67a', s: '#1c2630', S: '#33434f', G: '#5d7488' };
  drawPixels(ctx, colors, [
    '...g........g...',
    '....g......g....',
    '.....g....g.....',
    '......gggg......',
    'oooooooooooooooo',
    'oLLLLLLLLLLLLLLo',
    'oLoooooooooolddo',
    'oLossssssssolydo',
    'oLosSGsssssolddo',
    'oLosGssssssolydo',
    'oLosssssssSolddo',
    'oLossssssSSokkdo',
    'oLosssssSSsolldo',
    'oLoooooooooolldo',
    'oddddddddddddddo',
    'oooooooooooooooo',
    '.oLLLLLLLLLLLdo.',
    '.oddddddddddddo.',
    '.oooooooooooooo.',
    '.oldo......oldo.',
    '.oldo......oldo.',
    '..oo........oo..',
  ]);
  if (picture === undefined) return;
  // Someone reading the news, a sunset at sea, then a football match
  const pictures = [
    ['bbbbbbbb', 'bbbhhbbb', 'bbbffbbb', 'bbrrrrbb', 'brrrrrrb', 'wwwwwwww'],
    ['pppppppp', 'pppyyppp', 'ppyyyypp', 'cccyyccc', 'ccccyccc', 'cccycccc'],
    ['GGGGwGGG', 'gGrGwGGG', 'GGGwwwbG', 'GGGwGwGG', 'GrGwwwGG', 'GGGGwGbG'],
  ];
  const lit = { b: '#6fa8dc', h: '#5a3d2e', f: '#f0c8a0', r: '#d8574a', w: '#f4f8f8', p: '#f0a0a8', y: '#ffe08a', c: '#4f8fc4', G: '#74b85c', g: '#74b85c' };
  drawPixels(ctx, lit, pictures[picture], 3, 7);
}

/** On its own little table. */
function drawRadio(ctx: CanvasRenderingContext2D, on: boolean): void {
  const colors = { ...FURNITURE, R: '#d8705e', r: '#b34f45', q: '#833a38', g: '#8a96a0', s: '#3a2c30', S: '#6b5a58', y: on ? '#ffe89a' : '#7d6a4a' };
  drawPixels(ctx, colors, [
    '...........g..',
    '..........g...',
    '.........g....',
    '..oooooooooo..',
    '.oRRRRRRRRRro.',
    '.oRsSsSryyyqo.',
    '.oRSsSsryyyqo.',
    '.oRsSsSrrrrqo.',
    '.oRSsSsrSrSqo.',
    '.oqqqqqqqqqqo.',
    'oooooooooooooo',
    'oLLLLLLLLLLLdo',
    'oLlllllllllldo',
    'oddddddddddddo',
    'okkkkkkkkkkkko',
    'oooooooooooooo',
    '.oldo....oldo.',
    '.oldo....oldo.',
    '.oldo....oldo.',
    '.oldo....oldo.',
    '..oo......oo..',
  ]);
}

/** Open, the door is swung out to the right, like a fridge's. The hut stays in the middle. */
function drawOuthouse(ctx: CanvasRenderingContext2D, open: boolean): void {
  const colors = {
    o: OUTLINE,
    R: '#6d7f8c', // tin roof
    r: '#53636f',
    q: '#3e4b56',
    L: '#c2a67c', // planks: light, main, shaded, gaps
    l: '#a68a64',
    d: '#7d654a',
    k: '#5f4a35',
    b: '#1c151b', // dark inside
    w: '#e6dfcf', // the seat
    s: '#b3aa98',
  };
  const roof = [
    '......oooooo......',
    '....ooRRRRRRoo....',
    '..ooRRRRRRRRrroo..',
    'ooRRRRrRRrRRrrrroo',
    'oRRrRRrRRrRRrrrqqo',
    'oqqqqqqqqqqqqqqqqo',
    'oooooooooooooooooo',
  ];
  const wall = (middle: string) => `.oL${middle}do.`;
  const closed = [
    wall('kkkkkkkkkkkk'),
    wall('kLllkllkllLk'),
    wall('kLllkbbkllLk'), // a moon cut in the door
    wall('kLllbbkkllLk'),
    wall('kLllbbkkllLk'),
    wall('kLllkbbkllLk'),
    ...Array.from({ length: 5 }, () => wall('kLllkllkllLk')),
    wall('kLllkllkloLk'), // the handle
    wall('kLllkllkloLk'),
    ...Array.from({ length: 6 }, () => wall('kLllkllkllLk')),
  ];
  const inside = [
    wall('kkkkkkkkkkkk'),
    ...Array.from({ length: 9 }, () => wall('kbbbbbbbbbbk')),
    wall('kbbbbbbbbbbk'),
    wall('kwwwwwwwwwwk'),
    wall('kwwoooooowwk'),
    wall('kwoobbbboowk'),
    wall('kwwoooooowwk'),
    wall('kssssssssssk'),
    wall('kddkddkddkdk'),
    wall('kddkddkddkdk'),
    wall('kddkddkddkdk'),
  ];
  const base = [wall('dddddddddddd'), '.okkkkkkkkkkkkkko.', '.oooooooooooooooo.', '.oo............oo.'];
  drawPixels(ctx, colors, [...roof, ...(open ? inside : closed), ...base], 5, 1);
  if (!open) return;
  const door = ['oooooo', ...Array.from({ length: 19 }, (_, i) => (i > 9 && i < 12 ? 'Llklbo' : 'Llkldo')), 'oooooo'];
  drawPixels(ctx, colors, door, 20, 8);
}

const BENCH = { o: OUTLINE, L: '#cf9a62', l: '#b07a48', d: '#85572f', i: '#6f7a8c', I: '#4b5566' };

/** Wooden slats on iron ends. Drawn as the left half; the right is its mirror image, lit from the same side. */
function drawBenchHalf(ctx: CanvasRenderingContext2D, facing: 'up' | 'down', isRight: boolean): void {
  const front = [
    '..oooooooooooooo',
    '.oiLLLLLLLLLLLLL',
    '.oilllllllllllll',
    '.oiooooooooooooo',
    '.oiLLLLLLLLLLLLL',
    '.oilllllllllllll',
    '.oiooooooooooooo',
    'ooiooooooooooooo',
    'oiiiLLLLLLLLLLLL',
    'oIIillllllllllll',
    'ooIidddddddddddd',
    '.oIiLLLLLLLLLLLL',
    '.oIidddddddddddd',
    '.oIIoooooooooooo',
    '.oIIo...........',
    '.oIIo...........',
    '.oooo...........',
  ];
  // Seen from behind, and low enough to show the head of whoever is sitting here.
  const back = [
    '................',
    '................',
    '................',
    '................',
    '................',
    '..oooooooooooooo',
    '.oiLLLLLLLLLLLLL',
    '.oilllllllllllll',
    '.oiooooooooooooo',
    '.oiLLLLLLLLLLLLL',
    '.oilllllllllllll',
    '.oiddddddddddddd',
    '.oiooooooooooooo',
    '.oIIo...........',
    '.oIIo...........',
    '.oIIo...........',
    '.oooo...........',
  ];
  const rows = facing === 'up' ? back : front;
  drawPixels(ctx, BENCH, isRight ? rows.map((row) => [...row].reverse().join('')) : rows);
}

/** A bench facing left or right, with its slats running down the screen. Draws the part from row `top` on. */
function drawSideBench(ctx: CanvasRenderingContext2D, facing: 'left' | 'right', top: number): void {
  // The backrest is on the left, so whoever sits here looks right.
  const right = [
    '.ooo..........',
    'oiiIo.........',
    ...Array<string>(5).fill('oLldo.........'),
    'oLldoooooooooo',
    'oLldiiiiiiiiio',
    ...Array<string>(16).fill('oLldLLldoLLldo'),
    'oiiILLldoLLldo',
    'oiIILLldoLLldo',
    ...Array<string>(4).fill('oiIoLLldoLLldo'),
    'oiIoiiiiiiiiio',
    'oiIoIIIIIIIIIo',
    'oiIooooooooooo',
    'oiIo......oiIo',
    'oiIo......oiIo',
    'oiIo......oiIo',
    'oooo......oooo',
  ];
  const rows = facing === 'right' ? right : right.map((row) => [...row].reverse().join(''));
  drawPixels(ctx, BENCH, rows.slice(top));
}

/** A lump of rock, lit from the top left. Some are mossy. */
function drawBoulder(ctx: CanvasRenderingContext2D, variant: number): void {
  const rng = createRng(variant + 900);
  const phase = rng() * 6;
  const shades = ['#4a4e60', '#5f6478', '#787d92', '#959ab0', '#b6bbcd'];
  const [width, height] = [18, 15];
  const isRock = (x: number, y: number) => {
    const [dx, dy] = [(x + 0.5 - 9) / 8.6, (y + 0.5 - 8.2) / 6.6];
    const angle = Math.atan2(dy, dx);
    return y < height && Math.hypot(dx, dy) < 0.93 + 0.07 * Math.sin(3 * angle + phase) && y < 14;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isRock(x, y)) continue;
      const isEdge = !isRock(x - 1, y) || !isRock(x + 1, y) || !isRock(x, y - 1) || !isRock(x, y + 1);
      const light = 3.6 - (x / width) * 2 - (y / height) * 2.6 + (rng() - 0.5) * 0.9;
      const mossy = variant % 2 === 1 && y < 5 + Math.sin(x + phase) * 1.6;
      ctx.fillStyle = isEdge
        ? OUTLINE
        : mossy
          ? light > 2 ? '#7a9765' : '#56704f'
          : shades[Math.max(0, Math.min(4, Math.round(light + 0.4)))];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  // A crack
  ctx.fillStyle = shades[0];
  let x = 7 + Math.floor(rng() * 4);
  for (let y = 6; y < 11; y++) {
    ctx.fillRect(x, y, 1, 1);
    x += Math.floor(rng() * 3) - 1;
  }
}

function drawStump(ctx: CanvasRenderingContext2D, variant: number): void {
  const colors = { o: OUTLINE, L: '#e2bd88', l: '#c99a66', r: '#a17648', b: '#8a6542', B: '#a57d55', k: '#5a3d28', g: '#6f9a58', G: '#4f7a46' };
  drawPixels(ctx, colors, [
    '...oooooooooo...',
    '..oLLLLLLLLlo...',
    '.oLlrrrrrrllLo..',
    '.oLrLLllLLrllo..',
    '.oLrLrrrLlrllo..',
    '.oLlrLLLlrllbo..',
    '.oBllrrrrllbko..',
    '.oBbbllllbbkko..',
    '.oBbkbbbbkbbko..',
    'ooBbkbBbbkbbkoo.',
    'oBbbkbBbbkbbbkko',
    'okbkoobbkoobbkko',
    '.ooo..ooo..oooo.',
  ]);
  if (variant === 0) return;
  // Moss, and a shoot of new growth
  drawPixels(ctx, colors, ['gg.....', 'gGg....', '.gG....', '..g....'], 1, 6);
  drawPixels(ctx, colors, ['.g.g', '..g.', '..G.'], 8, 0);
}

/** Lying on its side, with the cut end to the right. */
function drawLog(ctx: CanvasRenderingContext2D, variant: number): void {
  const colors = { o: OUTLINE, L: '#a57d55', l: '#8a6542', d: '#6b4a2e', k: '#4d3422', E: '#e2bd88', e: '#c99a66', r: '#a17648', g: '#6f9a58', G: '#4f7a46' };
  drawPixels(ctx, colors, [
    '..ooooooooooooo...',
    '.oLLLLLLLLLLLooo..',
    'oLLllLLLllLLoEEeo.',
    'oLllllkkllloEerreo',
    'olllkkllllloErEEro',
    'olkkllllkkloErEero',
    'oldllllllldoEreero',
    'odllkkkllddoeerreo',
    'oddddddkkdddoeeeo.',
    '.okkkkkkkkkkkooo..',
    '..ooooooooooooo...',
    '..................',
  ]);
  if (variant === 1) drawPixels(ctx, colors, ['.ggg..gg.', 'gGgGggGg.', '.G..GG...'], 2, 1);
}

/** Two or three together, with spotted caps. */
function drawMushrooms(ctx: CanvasRenderingContext2D, variant: number): void {
  const caps = [
    { C: '#8ff0e4', c: '#4db9b8', d: '#2f7f8c' },
    { C: '#c9b4ff', c: '#8f78d8', d: '#5f4ba6' },
    { C: '#8fe0ff', c: '#4f9fd6', d: '#356fa6' },
  ];
  const colors = { ...caps[variant], o: OUTLINE, w: '#f2f6ea', s: '#b8c2b4' };
  drawPixels(ctx, colors, [
    '...oooo......',
    '..oCCcco.....',
    '.oCwCccdo....',
    'oCCCcwcddooo.',
    'occcccdddoCco',
    '.oooosooocwco',
    '...owso.oooo.',
    '...owso..oso.',
    '...owso..oso.',
    '...owsso.oo..',
    '....ooo......',
  ]);
}

/** Tall stems standing in the water, some with brown heads. */
function drawReeds(ctx: CanvasRenderingContext2D, variant: number): void {
  const rng = createRng(variant + 950);
  const fill = (color: string, x: number, y: number, width: number, height: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  fill('#5b9fb8', 1, 17, 12, 1); // ripples around the stems
  // Spaced so that the outlines don't swallow the stems
  for (let i = 0; i < 4; i++) {
    const x = 1 + i * 3 + Math.floor(rng() * 2);
    const top = 3 + Math.floor(rng() * 7);
    const [light, dark] = rng() < 0.5 ? ['#a9c86a', '#74964a'] : ['#8db35a', '#5f8442'];
    fill('#34502f', x + 1, top + 2, 1, 16 - top); // the shaded side
    fill(dark, x, top, 1, 18 - top);
    fill(light, x, top, 1, 9);
    if (i % 2 === variant % 2) {
      fill(OUTLINE, x - 1, top - 1, 3, 5);
      fill('#a86f42', x, top - 1, 1, 4);
      fill('#cf9860', x, top - 1, 1, 2);
    }
  }
}

function drawLilyPads(ctx: CanvasRenderingContext2D, variant: number): void {
  const colors = { o: '#1c4a44', L: '#86c46e', l: '#5fa05a', d: '#437a4b', p: '#f3b6d2', P: '#ffe6f2', y: '#f5d060' };
  drawPixels(ctx, colors, [
    '...ooooo.......',
    '.ooLLLlloo.....',
    'oLLLlLldd......',
    'oLlllldd..ooo..',
    'olLlldlllooLlo.',
    '.ollllllooLlldo',
    '..oooooo.olldo.',
    '..........ooo..',
  ], 0, variant % 2);
  if (variant < 2) return;
  drawPixels(ctx, colors, ['.p.p.', 'pPyPp', '.pPp.'], 3, 1 + (variant % 2));
}

/** Red, with a yellow warning label showing a flame. */
function drawBarrel(ctx: CanvasRenderingContext2D): void {
  const colors = {
    o: OUTLINE,
    L: '#f07a62', // light, main, shaded, darkest
    l: '#d0453a',
    d: '#a03029',
    k: '#74211f',
    m: '#b8bfcc', // the cap
    y: '#f5c542',
    s: '#c98f2a',
    f: '#2b1a1c', // the flame
  };
  drawPixels(ctx, colors, [
    '....oooooo....',
    '..ooLLLLlloo..',
    '.oLLlllmmlddo.',
    '.oLlllllllddo.',
    '.okddddddddko.',
    '.ookkkkkkkkoo.',
    '.oLllllllllko.',
    '.oLLlllllldko.',
    '.oyyyyfyyyyso.',
    '.oyyyffyyyyso.',
    '.oyyyfffyyyso.',
    '.oyyffffyyyso.',
    '.oyyyffyyyyso.',
    '.oLLlllllldko.',
    '.oLllllllldko.',
    '.okkkkkkkkkko.',
    '..okddddddko..',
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

/** Licking out of the cap, from the bottom of the picture up. */
function drawBarrelFlame(ctx: CanvasRenderingContext2D, size: number, frame: number): void {
  const heights = [
    [0, 2, 5, 7, 4, 1],
    [1, 4, 7, 5, 2, 0],
    [0, 3, 6, 8, 3, 2],
    [2, 3, 8, 6, 4, 0],
  ][frame];
  heights.forEach((base, i) => {
    const height = base === 0 ? 0 : base + size * 4;
    for (const [color, part] of [['#e2542f', 1], ['#ff9a3c', 0.7], ['#ffe58a', 0.35]] as const) {
      const tall = Math.floor(height * part);
      ctx.fillStyle = color;
      ctx.fillRect(1 + i, 13 - tall, 1, tall);
    }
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

/** A small lantern, flat against a wall or sticking out to one side of it. */
function drawSconce(ctx: CanvasRenderingContext2D, on: boolean, facing: Facing): void {
  const colors = {
    o: OUTLINE,
    m: '#76839a', // iron
    k: '#4b5566',
    L: on ? '#fffbe0' : '#8b93a1', // glass
    l: on ? '#ffd76a' : '#5f6775',
    d: on ? '#f0a94a' : '#4a515d',
  };
  const front = [
    '....oo....',
    '...ommo...',
    '..ommkko..',
    '.oooooooo.',
    '..oLLldo..',
    '..oLLldo..',
    '..oLlldo..',
    '..oLlldo..',
    '.oooooooo.',
    '..ommkko..',
    '...oooo...',
  ];
  // The wall is to its left.
  const right = [
    'oooooo....',
    'ommmmmo...',
    'oooommko..',
    'o.oooooooo',
    '...oLldo..',
    '...oLldo..',
    '...oLldo..',
    '...oLldo..',
    '..oooooooo',
    '...ommko..',
    '....ooo...',
  ];
  const left = right.map((row) => [...row].reverse().join(''));
  drawPixels(ctx, colors, facing === 'left' ? left : facing === 'right' ? right : front);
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

function drawWardrobe(ctx: CanvasRenderingContext2D, colors: Record<string, string>): void {
  drawPixels(ctx, { ...colors, o: OUTLINE }, [
    '.oooooooooooooo.',
    'oLLLLLLLLLLLLLLo',
    'oLlllllllllllldo',
    'oddddddddddddddo',
    'oooooooooooooooo',
    '.oLLLLLooLLLLLo.',
    '.oLllldooLllldo.',
    '.oLkkkdooLkkkdo.',
    '.oLklldooLklldo.',
    '.oLklldooLklldo.',
    '.oLklldooLklldo.',
    '.oLklldooLklldo.',
    '.oLllhdooLhlldo.',
    '.oLllhdooLhlldo.',
    '.oLllldooLllldo.',
    '.oLkkkdooLkkkdo.',
    '.oLklldooLklldo.',
    '.oLklldooLklldo.',
    '.oLllldooLllldo.',
    '.oddddddddddddo.',
    'oooooooooooooooo',
    'oLlllllllllllldo',
    'okkkkkkkkkkkkkko',
    'oooooooooooooooo',
    '.oo..........oo.',
  ]);
}

/** Open, the door is swung out to the right, showing the shelves on its inside. The body stays in the middle. */
function drawFridge(ctx: CanvasRenderingContext2D, open: boolean): void {
  const colors = {
    o: OUTLINE,
    L: '#f4f8f8', // enamel: light, main, shaded
    l: '#d3dee3',
    d: '#9fb0ba',
    k: '#70808b',
    h: '#59656f', // handles
    I: '#e4f8ff', // lit inside
    i: '#a9e2fb',
    s: '#5fa9cf', // shelves
    r: '#d8574a',
    g: '#6fae52',
    y: '#f0c552',
    w: '#ffffff',
  };
  const top = [
    '.oooooooooooo.',
    'oLLLLLLLLLLLLo',
    'oLLLLLLLLLLLdo',
    'oddddddddddddo',
    'oLlllllllllldo',
    'oLhllllllllldo',
    'oLhllllllllldo',
    'oLlllllllllldo',
    'oddddddddddddo',
    'oooooooooooooo',
  ];
  const closed = [
    'oLLLLLLLLLLLdo',
    'oLhllllllllldo',
    'oLhllllllllldo',
    'oLhllllllllldo',
    'oLhllllllllldo',
    ...Array.from({ length: 6 }, () => 'oLlllllllllldo'),
    'oddddddddddddo',
    'okkkkkkkkkkkko',
    'oooooooooooooo',
    '.oo........oo.',
  ];
  const inside = [
    'oIIIIIIIIIIIIo',
    'oIiwwirriiyyIo',
    'oIiwwirriiyyIo',
    'osssssssssssso',
    'oIIIIIIIIIIIIo',
    'oIiggiiiwwriIo',
    'oIggggiiwwriIo',
    'osssssssssssso',
    'oIiiiiiiiiiiIo',
    'oIiyyyirrggiIo',
    'osssssssssssso',
    'oddddddddddddo',
    'okkkkkkkkkkkko',
    'oooooooooooooo',
    '.oo........oo.',
  ];
  const door = [
    'ooooooo',
    'Llllldo',
    'Liwyido',
    'Liwyido',
    'Lssssdo',
    'Liiiido',
    'Lirgido',
    'Lirgido',
    'Lssssdo',
    'Liiiido',
    'Liiiido',
    'Llllldo',
    'ddddddo',
    'ooooooo',
  ];
  drawPixels(ctx, colors, [...top, ...(open ? inside : closed)], 7, 0);
  if (open) drawPixels(ctx, colors, door, 21, 10);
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
