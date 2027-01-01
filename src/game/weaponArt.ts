import type { WeaponKind } from '../sim/weapons';
import { drawPixels } from './pixels';

const OUTLINE = '#1a1420';
const FISH = {
  o: OUTLINE,
  G: '#b9c98f', // sickly scales: light, main, shaded
  g: '#86996a',
  k: '#5c6b4a',
  p: '#b98a9a', // rotten flesh, with ribs showing
  b: '#efe9d2',
  w: '#f4f0dc',
  x: '#2a1d2e',
};
/** How far an arm is stretched out for a punch: partly, then fully. */
export const PUNCH_STAGES = [1, 2];
export const punchTexture = (stage: number) => `punch-${stage}`;
const PUNCH = [
  '.......oooo.',
  'oooooooossso',
  'ssssssssssso',
  'SSSSSSSSsSSo',
  'oooooooooooo',
];
const punchWidth = (stage: number) => (stage === 1 ? 8 : 12);

const HAND = { o: OUTLINE, s: '#f0c090', S: '#cf9468' };

interface HeldWeapon {
  key: string;
  width: number;
  height: number;
  hand: { x: number; y: number }; // the point it turns around
  muzzle: { x: number; y: number };
  shotKey: string;
  /** Too big to hold in front of the body without hiding the face. */
  bulky: boolean;
  paint: (ctx: CanvasRenderingContext2D) => void;
}

/** Weapons as held, pointing right, each drawn with the hand that holds it. */
export const HELD_WEAPONS: Record<WeaponKind, HeldWeapon> = {
  fists: {
    key: 'held-fists',
    width: 5,
    height: 3,
    hand: { x: 2.5, y: 1 },
    muzzle: { x: 4, y: 1 },
    shotKey: 'bullet', // unused, since nothing is fired
    bulky: false,
    paint: (ctx) => drawPixels(ctx, HAND, ['ossSo', 'osSSo', '.ooo.']),
  },
  gun: {
    key: 'held-gun',
    width: 12,
    height: 6,
    hand: { x: 2.5, y: 4 },
    muzzle: { x: 12, y: 1.5 },
    shotKey: 'bullet',
    bulky: false,
    paint: (ctx) =>
      drawPixels(ctx, { ...HAND, G: '#d5dae6', g: '#8d93a6' }, [
        '.ooooooooooo',
        'oGGGGGGGGGgo',
        'ogggggoooooo',
        'ossSoo......',
        'osSSo.......',
        '.ooo........',
      ]),
  },
  rocketLauncher: {
    key: 'held-rocketLauncher',
    width: 18,
    height: 8,
    hand: { x: 5.5, y: 6 },
    muzzle: { x: 17, y: 2.5 },
    shotKey: 'rocket',
    bulky: true,
    paint: (ctx) =>
      drawPixels(ctx, { ...HAND, G: '#a3b878', g: '#71894f', k: '#4d6039', d: '#343c30', y: '#e8c050' }, [
        'ooooooooooooooooo.',
        'odGGGGGGyGGGGGGdoo',
        'odggggggyggggggddo',
        'odkkkkkkykkkkkkddo',
        'ooooooooooooooooo.',
        '...ossSo.odo......',
        '...osSSo.ooo......',
        '....ooo...........',
      ]),
  },
  chainsaw: {
    key: 'chainsaw-0-held',
    width: 22,
    height: 9,
    hand: { x: 3.5, y: 6.5 },
    muzzle: { x: 21, y: 5 },
    shotKey: 'chainsaw-0', // unused, since it has a view of its own
    bulky: true,
    paint: (ctx) => drawChainsaw(ctx, 0, false, true),
  },
  fishGrenade: {
    key: 'held-fishGrenade',
    width: 17,
    height: 9,
    hand: { x: 3.5, y: 5 }, // by the tail
    muzzle: { x: 14, y: 4 },
    shotKey: 'fish', // unused, since it's thrown rather than fired
    bulky: false,
    paint: (ctx) =>
      drawPixels(ctx, { ...FISH, ...HAND }, [
        '.oo.....ooo......',
        'ogko..oogGoooo...',
        'okgkooGGGGGGGGoo.',
        '.ookgbpbpgGGGwxGo',
        '.ossSpbpbggGGxwgo',
        '.osSSobpbgggggkko',
        '..oookkkkkkkkoo..',
        '......ooookooo...',
        '..........oo.....',
      ]),
  },
};

/** `chain` steps as it runs. A thrown one has no hand on it. */
export const chainsawTexture = (chain: number, isBloody: boolean, isHeld: boolean) =>
  `chainsaw-${chain % 2}${isBloody ? '-bloody' : ''}${isHeld ? '-held' : ''}`;

function drawChainsaw(ctx: CanvasRenderingContext2D, chain: number, isBloody: boolean, isHeld: boolean): void {
  const steel = { t: '#c9ced8', T: '#6c7284', L: '#e4e8f0', l: '#a2a8bd' };
  const blood = { t: '#d8453c', T: '#8a2229', L: '#c23a35', l: '#a2a8bd' };
  const colors = { ...HAND, ...(isBloody ? blood : steel), R: '#f2a03c', r: '#d9782c', d: '#9c4f22', k: '#3a3440', y: '#f4e3b0' };
  if (!isHeld) Object.assign(colors, { s: colors.r, S: colors.d });
  const teeth = chain === 0 ? 'tT.tT.tT.' : '.tT.tT.tT';
  drawPixels(ctx, colors, [
    '...oooooo.............',
    '..okkkkkko............',
    `.ooooooookoo${teeth}.`,
    'oRRRRRRRRkoooooooooo..',
    'orryyrrrrkoLLLLLLLLLo.',
    'orryyrrrrkollllLllllLo',
    'oossSoddddoooooooooo..',
    `.osSSooooooo${[...teeth].reverse().join('')}.`,
    '..ooo.................',
  ]);
}

export const GAS_PUFFS = 4;
const GAS_SIZE = 34;

export const EXPLOSION_FRAMES = 7;
const EXPLOSION_SIZE = 96;

interface Art {
  key: string;
  width: number;
  height: number;
  paint: (ctx: CanvasRenderingContext2D) => void;
}

/** Pointing right, with the barrel in the middle of the left edge. Shots alternate between them. */
const MUZZLE_FLASHES = [
  [
    '..oo.....',
    '.oyyo....',
    'wwwyyyo..',
    'wwwwwwyyo',
    'wwwyyyo..',
    '.oyyo....',
    '..oo.....',
  ],
  [
    'oy...o...',
    '.yyoyo...',
    'wwwwyyo..',
    'wwwwwyo..',
    'wwwwyyo..',
    '.yyoyo...',
    'oy...o...',
  ],
];
export const MUZZLE_FLASH_LOOKS = MUZZLE_FLASHES.length;

export const WEAPON_ART: Art[] = [
  ...Object.values(HELD_WEAPONS),
  ...PUNCH_STAGES.map((stage) => ({
    key: punchTexture(stage),
    width: punchWidth(stage),
    height: PUNCH.length,
    paint: (ctx: CanvasRenderingContext2D) => drawPixels(ctx, HAND, PUNCH.map((row) => row.slice(-punchWidth(stage)))),
  })),
  ...[0, 1].flatMap((chain) =>
    [false, true].flatMap((isBloody) =>
      [false, true].map((isHeld) => ({
        key: chainsawTexture(chain, isBloody, isHeld),
        width: 22,
        height: 9,
        paint: (ctx: CanvasRenderingContext2D) => drawChainsaw(ctx, chain, isBloody, isHeld),
      })),
    ),
  ).filter(({ key }) => key !== HELD_WEAPONS.chainsaw.key), // already there
  ...[0, 1, 2, 3].map((i) => ({
    key: `bloodSplat-${i}`,
    width: 16,
    height: 10,
    paint: (ctx: CanvasRenderingContext2D) => drawBloodSplat(ctx, i),
  })),
  {
    key: 'bullet',
    width: 5,
    height: 3,
    paint: (ctx) => drawPixels(ctx, { y: '#ffd75e', w: '#fff6d0' }, ['.yyy.', 'yywww', '.yyy.']),
  },
  {
    key: 'rocket',
    width: 13,
    height: 7,
    paint: (ctx) =>
      drawPixels(ctx, { o: OUTLINE, L: '#e8ecf4', l: '#a2a8bd', r: '#d9483b', R: '#f27a62', f: '#ff9a3c', y: '#ffe58a' }, [
        '..oo.........',
        '..oroooooo...',
        '.fooLLLLRRoo.',
        'fyyolllllrrro',
        '.fooLlllrroo.',
        '..oroooooo...',
        '..oo.........',
      ]),
  },
  { key: 'smoke', width: 4, height: 4, paint: (ctx) => drawPuff(ctx, '#8b8794') },
  {
    key: 'fish',
    width: 17,
    height: 9,
    paint: (ctx) =>
      drawPixels(ctx, FISH, [
        '.oo.....ooo......',
        'ogko..oogGoooo...',
        'okgkooGGGGGGGGoo.',
        '.okkgbpbpgGGGwxGo',
        '.ogkgpbpbggGGxwgo',
        'okgkoobpbgggggkko',
        'ogkookkkkkkkkoo..',
        '.oo...ooookooo...',
        '..........oo.....',
      ]),
  },
  { key: 'fishBit', width: 4, height: 2, paint: (ctx) => drawPixels(ctx, FISH, ['bggb', '.pk.']) },
  { key: 'gasPuff', width: 4, height: 4, paint: (ctx) => drawPuff(ctx, '#9cc23c') },
  { key: 'vomitDrop', width: 2, height: 2, paint: (ctx) => drawPixels(ctx, { v: '#a4c639' }, ['vv', 'vv']) },
  ...[0, 1, 2].map((i) => ({
    key: `puddle-${i}`,
    width: 18,
    height: 10,
    paint: (ctx: CanvasRenderingContext2D) => drawPuddle(ctx, i),
  })),
  ...Array.from({ length: GAS_PUFFS }, (_, i) => ({
    key: `gas-${i}`,
    width: GAS_SIZE,
    height: GAS_SIZE,
    paint: (ctx: CanvasRenderingContext2D) => drawGas(ctx, i),
  })),
  { key: 'droplet', width: 2, height: 2, paint: (ctx) => drawPixels(ctx, { l: '#a9dcea', b: '#6fb3cc' }, ['lb', 'bb']) },
  { key: 'blood', width: 2, height: 2, paint: (ctx) => drawPixels(ctx, { r: '#a8322f' }, ['rr', 'rr']) },
  { key: 'fire', width: 4, height: 4, paint: (ctx) => drawPuff(ctx, '#ff9a3c') },
  ...MUZZLE_FLASHES.map((rows, i) => ({
    key: `muzzleFlash-${i}`,
    width: rows[0].length,
    height: rows.length,
    paint: (ctx: CanvasRenderingContext2D) => drawPixels(ctx, { w: '#fffbe0', y: '#ffd76a', o: '#ff9a3c' }, rows),
  })),
  { key: 'scorch', width: 56, height: 44, paint: drawScorch },
  ...Array.from({ length: EXPLOSION_FRAMES }, (_, i) => ({
    key: `explosion-${i}`,
    width: EXPLOSION_SIZE,
    height: EXPLOSION_SIZE,
    paint: (ctx: CanvasRenderingContext2D) => drawExplosion(ctx, i),
  })),
];

function drawPuff(ctx: CanvasRenderingContext2D, color: string): void {
  drawPixels(ctx, { c: color }, ['.cc.', 'cccc', 'cccc', '.cc.']);
}

/** A lumpy radius, so that blasts aren't perfect circles. */
const lumpy = (angle: number, turn: number) =>
  1 + 0.08 * Math.sin(5 * angle + turn) + 0.06 * Math.sin(9 * angle - turn * 2);

/** A fireball that swells, then hollows out from the middle into smoke. */
function drawExplosion(ctx: CanvasRenderingContext2D, frame: number): void {
  const outer = [16, 30, 39, 43, 45, 46, 46][frame];
  const hole = [0, 0, 0, 14, 27, 36, 42][frame];
  const bands = [
    ['#ffffff', '#ffffff', '#ffe58a'],
    ['#ffffff', '#ffe58a', '#ff9a3c'],
    ['#ffe58a', '#ff9a3c', '#e2542f'],
    ['#ffe58a', '#ff9a3c', '#a83a2c'],
    ['#ff9a3c', '#a83a2c', '#5a4650'],
    ['#a83a2c', '#5a4650', '#4a4250'],
    ['#5a4650', '#4a4250', '#4a4250'],
  ][frame];
  for (let y = 0; y < EXPLOSION_SIZE; y++) {
    for (let x = 0; x < EXPLOSION_SIZE; x++) {
      const dx = x + 0.5 - EXPLOSION_SIZE / 2;
      const dy = y + 0.5 - EXPLOSION_SIZE / 2;
      const distance = Math.hypot(dx, dy) / lumpy(Math.atan2(dy, dx), frame * 0.4);
      if (distance > outer || distance < hole) continue;
      // Later frames break up into a checkerboard as they fade.
      if (frame >= 5 && (x + y) % 2 === 0) continue;
      const dither = (x + y) % 2 === 0 ? 0.08 : -0.08;
      const depth = (distance - hole) / (outer - hole) + dither;
      ctx.fillStyle = bands[depth < 0.45 ? 0 : depth < 0.75 ? 1 : 2];
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

/** One billow of gas: solid in the middle, breaking up into dither at the rim. */
function drawGas(ctx: CanvasRenderingContext2D, variant: number): void {
  for (let y = 0; y < GAS_SIZE; y++) {
    for (let x = 0; x < GAS_SIZE; x++) {
      const dx = (x + 0.5) / GAS_SIZE - 0.5;
      const dy = (y + 0.5) / GAS_SIZE - 0.5;
      const distance = (Math.hypot(dx, dy) * 2) / lumpy(Math.atan2(dy, dx), variant * 1.9);
      if (distance > 0.86 || (distance > 0.62 && (x + y) % 2 === 0)) continue;
      const shade = dx + dy + 0.12 * Math.sin(x * 0.7 + variant * 2) * Math.cos(y * 0.6);
      ctx.fillStyle = shade < -0.18 ? '#c9e265' : shade < 0.16 ? '#94b838' : '#64862a';
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawPuddle(ctx: CanvasRenderingContext2D, variant: number): void {
  const [width, height] = [18, 10];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x + 0.5) / width - 0.5;
      const dy = (y + 0.5) / height - 0.5;
      const distance = (Math.hypot(dx, dy) * 2) / (lumpy(Math.atan2(dy, dx), variant * 2.3) * 0.88);
      if (distance > 1) continue;
      const chunk = (x * 7 + y * 13 + variant * 5) % 17;
      ctx.fillStyle =
        distance > 0.8 ? '#5f7a22' : chunk === 0 ? '#e0a848' : chunk === 5 ? '#dcf088' : dy < -0.1 ? '#b8d850' : '#94b838';
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

/** A few drops that have landed together. */
function drawBloodSplat(ctx: CanvasRenderingContext2D, variant: number): void {
  const drops = [[8, 5, 3.4], [3, 3, 1.4], [13, 7, 1.7], [12, 2, 1], [4, 8, 1.2]];
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 16; x++) {
      const isWet = (px: number, py: number) =>
        drops.some(([dx, dy, size], i) => {
          const shiftX = Math.sin(variant * 2.1 + i * 1.7) * 1.5;
          return Math.hypot((px + 0.5 - dx - shiftX) * 0.8, py + 0.5 - dy) < size * (0.8 + 0.2 * Math.sin(variant * 3 + i));
        });
      if (!isWet(x, y)) continue;
      ctx.fillStyle = !isWet(x, y + 1) ? '#5e1a20' : !isWet(x, y - 1) ? '#b5383a' : '#8a2229';
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

/** The burn mark left on the ground. */
function drawScorch(ctx: CanvasRenderingContext2D): void {
  const [width, height] = [56, 44];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x + 0.5) / width - 0.5;
      const dy = (y + 0.5) / height - 0.5;
      const distance = (Math.hypot(dx, dy) * 2) / lumpy(Math.atan2(dy, dx), 1);
      if (distance > 0.92 || (distance > 0.6 && (x + y) % 2 === 0)) continue;
      ctx.fillStyle = distance < 0.4 ? 'rgba(10, 7, 12, 0.6)' : 'rgba(10, 7, 12, 0.4)';
      ctx.fillRect(x, y, 1, 1);
    }
  }
}
