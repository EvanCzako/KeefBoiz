import { createRng } from '../sim/rng';
import type { PropKind } from '../sim/props';
import { drawPixels } from './pixels';

const OUTLINE = '#0f0b14';
const BUSH_VARIANTS = 4;
const CAN_COLORS = [
  { L: '#b4bac6', l: '#8e94a3', g: '#777d8d', k: '#5b6070', d: '#4a4e5d' }, // steel
  { L: '#7fae8a', l: '#5b8a69', g: '#4a7557', k: '#375a43', d: '#2d4a38' }, // green
];

export const LAMP_ON = 'lamp-on';
export const LAMP_OFF = 'lamp-off';

export const PROP_DEBRIS_COLORS: Record<PropKind, string> = {
  trashCan: '#a3a9b6',
  lamp: '#ffe08a',
  bush: '#5f9a4c',
};

/** The texture for a prop, given a random number that picks among its looks. */
export function propTexture(kind: PropKind, random: number): string {
  if (kind === 'lamp') return LAMP_ON;
  if (kind === 'bush') return `bush-${random % BUSH_VARIANTS}`;
  return `trashCan-${random % CAN_COLORS.length}`;
}

interface Art {
  key: string;
  width: number;
  height: number;
  paint: (ctx: CanvasRenderingContext2D) => void;
}

export const PROP_ART: Art[] = [
  { key: LAMP_ON, width: 12, height: 40, paint: (ctx) => drawLamp(ctx, true) },
  { key: LAMP_OFF, width: 12, height: 40, paint: (ctx) => drawLamp(ctx, false) },
  { key: 'light-pool', width: 112, height: 80, paint: (ctx) => drawLight(ctx, 112, 80, 0.3) },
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

/** A soft ellipse in chunky bands with dithered joins, to be blended additively. */
function drawLight(ctx: CanvasRenderingContext2D, width: number, height: number, strength: number): void {
  const bands = 5;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.hypot((x + 0.5) / width - 0.5, (y + 0.5) / height - 0.5) * 2;
      const dither = (x + y) % 2 === 0 ? 0.25 : -0.25;
      const level = Math.min(bands, Math.floor((1 - distance) * bands + 0.5 + dither));
      if (level <= 0) continue;
      ctx.fillStyle = `rgba(255, 196, 104, ${(level / bands) * strength})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawBush(ctx: CanvasRenderingContext2D, variant: number): void {
  const rng = createRng(variant + 300);
  const [width, height] = [20, 16];
  // Overlapping round clumps of leaves, each lit from the top left.
  const clumps = [
    { x: 5.5, y: 10, r: 4.5 },
    { x: 14, y: 10, r: 4.7 },
    { x: 10, y: 11, r: 4 },
    { x: 8 + rng() * 4, y: 6, r: 4.6 + rng() * 0.8 },
  ];
  const clumpAt = (x: number, y: number) => clumps.findLast((c) => Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) <= c.r);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const clump = clumpAt(x, y);
      if (!clump) continue;
      const edge = !clumpAt(x - 1, y) || !clumpAt(x + 1, y) || !clumpAt(x, y - 1) || !clumpAt(x, y + 1);
      const shade = (x + 0.5 - clump.x + (y + 0.5 - clump.y) * 1.5) / clump.r + (rng() - 0.5) * 0.9;
      ctx.fillStyle = edge
        ? OUTLINE
        : shade < -0.8
          ? '#7fb85c'
          : shade < 0.1
            ? '#4f8a43'
            : shade < 0.9
              ? '#3a6b3a'
              : '#2a4f31';
      ctx.fillRect(x, y, 1, 1);
    }
  }
  if (variant === 0) {
    for (const [x, y] of [[5, 9], [10, 5], [14, 11], [9, 12], [15, 8]]) {
      ctx.fillStyle = '#e0524a'; // berries
      ctx.fillRect(x, y, 1, 1);
    }
  }
}
