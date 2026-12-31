import { createRng, type Rng } from '../sim/rng';

const OUTLINE = '#0f0b14';
const WIDTH = 34;
const HEIGHT = 44;
const SHAPES = 2; // drawings of each species
const CENTRE = WIDTH / 2;

/** Lit to shaded. */
type Leaves = readonly [string, string, string, string];
interface Trunk {
  light: string;
  main: string;
  dark: string;
}

const BARK: Trunk = { light: '#8a6542', main: '#6b4a2e', dark: '#4a3220' };
const BIRCH_BARK: Trunk = { light: '#e6e2d8', main: '#c4beb2', dark: '#8d877e' };
const DEAD_BARK: Trunk = { light: '#8c8078', main: '#6a5f5a', dark: '#4a423f' };

interface Species {
  shape: 'round' | 'tall' | 'pine';
  trunk: Trunk;
  leaves: Leaves;
  /** Fruit or flowers. */
  dots?: string;
  /** Colours of what drifts down from it, if anything. */
  falling?: number[];
}

/** In the same order as their rubble in rubbleArt.ts. */
export const SPECIES: Species[] = [
  { shape: 'round', trunk: BARK, leaves: ['#6fae55', '#47803f', '#336137', '#25462e'], dots: '#d8483f' }, // apple
  { shape: 'pine', trunk: BARK, leaves: ['#4f9272', '#2f6b56', '#235044', '#1a3a35'] },
  { shape: 'tall', trunk: BIRCH_BARK, leaves: ['#b5cc62', '#86a546', '#637f3a', '#475d30'] },
  { shape: 'round', trunk: BARK, leaves: ['#f0a04a', '#cc6c33', '#a04a2c', '#743228'], falling: [0xf0a04a, 0xcc6c33, 0xd8843a] }, // autumn
  { shape: 'round', trunk: BARK, leaves: ['#f7c6d6', '#dd93b0', '#b56a8e', '#84496b'], dots: '#fff0f5', falling: [0xf7c6d6, 0xdd93b0, 0xfff0f5] }, // blossom
];

/** `random` picks among the looks. */
export const treeTexture = (random: number) => `tree-${random % SPECIES.length}-${(random >>> 8) % SHAPES}`;
export const fallingColors = (random: number) => SPECIES[random % SPECIES.length].falling;
export const deadTreeTexture = (random: number) => `deadTree-${(random >>> 8) % SHAPES}`;

export const TREE_ART = Array.from({ length: SHAPES }, (_, shape) => [
  ...SPECIES.map((species, i) => ({
    key: `tree-${i}-${shape}`,
    width: WIDTH,
    height: HEIGHT,
    paint: (ctx: CanvasRenderingContext2D) => drawTree(ctx, species, createRng(900 + i * 10 + shape)),
  })),
  {
    key: `deadTree-${shape}`,
    width: WIDTH,
    height: HEIGHT,
    paint: (ctx: CanvasRenderingContext2D) => drawDeadTree(ctx, shape === 1),
  },
]).flat();

interface Clump {
  x: number;
  y: number;
  r: number;
}

/** Overlapping round clumps of leaves, each lit from the top left. Later ones are in front. */
export function drawLeaves(
  ctx: CanvasRenderingContext2D,
  rng: Rng,
  clumps: Clump[],
  [lit, main, shaded, dark]: Leaves,
  width: number,
  height: number,
): void {
  const clumpAt = (x: number, y: number) => clumps.findLast((c) => Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) <= c.r);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const clump = clumpAt(x, y);
      if (!clump) continue;
      const edge = !clumpAt(x - 1, y) || !clumpAt(x + 1, y) || !clumpAt(x, y - 1) || !clumpAt(x, y + 1);
      const shade = (x + 0.5 - clump.x + (y + 0.5 - clump.y) * 1.5) / clump.r + (rng() - 0.5) * 0.9;
      ctx.fillStyle = edge ? OUTLINE : shade < -0.8 ? lit : shade < 0.1 ? main : shade < 0.9 ? shaded : dark;
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawTrunk(ctx: CanvasRenderingContext2D, { light, main, dark }: Trunk, top: number): void {
  const fill = (color: string, x: number, y: number, width: number, height: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(CENTRE + x, y, width, height);
  };
  const bottom = HEIGHT - 1;
  fill(OUTLINE, -4, top, 8, bottom - top);
  fill(OUTLINE, -6, bottom - 3, 12, 4); // roots
  fill(main, -3, top, 6, bottom - top);
  fill(light, -3, top, 2, bottom - top);
  fill(dark, 1, top, 2, bottom - top);
  fill(main, -5, bottom - 2, 10, 2);
  fill(light, -5, bottom - 2, 3, 1);
  fill(dark, 2, bottom - 2, 3, 2);
  for (let y = top + 2; y < bottom - 3; y += 4) fill(dark, y % 8 < 4 ? -2 : 0, y, 2, 1); // bark
}

function drawTree(ctx: CanvasRenderingContext2D, { shape, trunk, leaves, dots }: Species, rng: Rng): void {
  drawTrunk(ctx, trunk, 24);
  if (shape === 'pine') {
    drawPine(ctx, rng, leaves);
    return;
  }
  const jitter = () => (rng() - 0.5) * 3;
  const clumps =
    shape === 'round'
      ? [
          { x: 9 + jitter() / 2, y: 21, r: 7.5 },
          { x: 25 + jitter() / 2, y: 21, r: 7.5 },
          { x: 17 + jitter(), y: 9.5, r: 8.5 },
          { x: 10.5 + jitter(), y: 14, r: 7.5 },
          { x: 23.5 + jitter(), y: 14, r: 7.5 },
          { x: 17 + jitter(), y: 21, r: 8 },
        ]
      : [
          { x: 17 + jitter() / 2, y: 7, r: 6 },
          { x: 12.5 + jitter(), y: 14, r: 6.5 },
          { x: 21.5 + jitter(), y: 15, r: 6.5 },
          { x: 17 + jitter(), y: 23, r: 7.5 },
        ];
  drawLeaves(ctx, rng, clumps, leaves, WIDTH, HEIGHT);

  if (!dots) return;
  ctx.fillStyle = dots;
  for (let i = 0; i < 9; i++) {
    const { x, y, r } = clumps[i % clumps.length];
    const angle = rng() * Math.PI * 2;
    const size = i % 3 === 0 ? 2 : 1;
    ctx.fillRect(Math.round(x + Math.cos(angle) * r * 0.55), Math.round(y + Math.sin(angle) * r * 0.55), size, size);
  }
}

/** Overlapping tiers with jagged hems, widest at the bottom. */
function drawPine(ctx: CanvasRenderingContext2D, rng: Rng, [lit, main, shaded, dark]: Leaves): void {
  const tiers = [
    { top: 17, bottom: 33, half: 13 },
    { top: 9, bottom: 24, half: 10.5 },
    { top: 1, bottom: 15, half: 8 },
  ];
  for (const { top, bottom, half } of tiers) {
    const hem = Array.from({ length: WIDTH }, (_, x) => (x % 4 < 2 ? 0 : 1) + (rng() < 0.3 ? 1 : 0));
    const inside = (x: number, y: number) =>
      y >= top && y <= bottom - hem[x] && Math.abs(x + 0.5 - CENTRE) <= ((y - top + 1) / (bottom - top + 1)) * half + 0.5;
    for (let y = top; y <= bottom; y++) {
      for (let x = 1; x < WIDTH - 1; x++) {
        if (!inside(x, y)) continue;
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
        const across = (x + 0.5 - CENTRE) / half + ((y - top) / (bottom - top)) * 0.5 + (rng() - 0.5) * 0.7;
        ctx.fillStyle = edge ? OUTLINE : across < -0.4 ? lit : across < 0.3 ? main : across < 0.8 ? shaded : dark;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
}

function drawDeadTree(ctx: CanvasRenderingContext2D, mirrored: boolean): void {
  const { light, main } = DEAD_BARK;
  drawTrunk(ctx, DEAD_BARK, 20);
  // Each branch is a line from one point to another, in pixels.
  const branches = [
    [15, 22, 5, 9],
    [18, 21, 27, 7],
    [17, 21, 15, 3],
    [9, 14, 3, 14],
    [23, 13, 31, 14],
    [16, 11, 21, 4],
  ];
  const paint = (color: string, grow: number) => {
    ctx.fillStyle = color;
    branches.forEach(([x1, y1, x2, y2], i) => {
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(x1 + ((x2 - x1) * s) / steps);
        const y = Math.round(y1 + ((y2 - y1) * s) / steps);
        const width = i < 3 && s < steps * 0.6 ? 2 : 1; // tapering
        const left = mirrored ? WIDTH - x - width : x;
        ctx.fillRect(left - grow, y - grow, width + grow * 2, 1 + grow * 2);
      }
    });
  };
  paint(OUTLINE, 1);
  paint(main, 0);
  // Joins the branches to the trunk, over their outlines.
  ctx.fillStyle = main;
  ctx.fillRect(CENTRE - 2, 20, 4, 4);
  ctx.fillStyle = light;
  ctx.fillRect(CENTRE - 3, 23, 2, 6);
}
