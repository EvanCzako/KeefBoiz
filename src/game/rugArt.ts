import { TILE_SIZE } from '../sim/world';

// Rugs, in a few patterns, drawn to whatever size is needed.

const MARGIN = 2; // of bare floor around the edge, px
const FRINGE = 2;

interface Style {
  main: string;
  light: string;
  dark: string;
  border: string;
  pattern: 'diamonds' | 'stripes' | 'rings';
}

const STYLES: Style[] = [
  { main: '#8c3f46', light: '#c98a5e', dark: '#6b2f3a', border: '#d9b98a', pattern: 'diamonds' }, // wine
  { main: '#3f6078', light: '#8fb3bd', dark: '#2f485e', border: '#d6cfb8', pattern: 'rings' }, // blue
  { main: '#5d7552', light: '#a8b57e', dark: '#48603f', border: '#d8cfa4', pattern: 'stripes' }, // green
  { main: '#a8764a', light: '#dcb27c', dark: '#80553a', border: '#5f4038', pattern: 'diamonds' }, // ochre
  { main: '#6a4f74', light: '#a98fae', dark: '#513c5c', border: '#cdbfae', pattern: 'rings' }, // plum
];

/** The texture for a rug of this size, given a random number that picks its style. Sizes are in tiles. */
export const rugTexture = (random: number, width: number, height: number) => `rug-${random % STYLES.length}-${width}x${height}`;

export const RUG_ART = STYLES.flatMap((style, i) =>
  [2, 3, 4].flatMap((width) =>
    [2, 3].map((height) => ({
      key: rugTexture(i, width, height),
      width: width * TILE_SIZE,
      height: height * TILE_SIZE,
      paint: (ctx: CanvasRenderingContext2D) => drawRug(ctx, style, width * TILE_SIZE, height * TILE_SIZE),
    })),
  ),
);

function drawRug(ctx: CanvasRenderingContext2D, { main, light, dark, border, pattern }: Style, fullWidth: number, fullHeight: number): void {
  const fill = (color: string, x: number, y: number, width = 1, height = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  const left = MARGIN + FRINGE;
  const top = MARGIN + 1;
  const width = fullWidth - left * 2;
  const height = fullHeight - top * 2;

  // The fringe at either end, and a thin shadow on the floor
  for (let y = 0; y < height; y += 2) {
    fill(border, left - FRINGE, top + y, FRINGE);
    fill(border, left + width, top + y, FRINGE);
  }
  fill('rgba(15, 11, 20, 0.35)', left, top + height, width);

  fill(dark, left, top, width, height);
  fill(border, left + 1, top + 1, width - 2, height - 2);
  fill(main, left + 2, top + 2, width - 4, height - 4);

  // Mirrored about the middle, so that it's symmetrical at any size
  const [innerWidth, innerHeight] = [width - 8, height - 8];
  for (let y = 0; y < innerHeight; y++) {
    for (let x = 0; x < innerWidth; x++) {
      const dx = Math.abs(x - (innerWidth - 1) / 2);
      const dy = Math.abs(y - (innerHeight - 1) / 2);
      let color: string | null = null;
      if (pattern === 'diamonds') {
        const band = Math.floor(dx + dy) % 9;
        color = band === 0 ? light : band === 4 ? dark : null;
      } else if (pattern === 'stripes') {
        const band = Math.floor(dx) % 8;
        color = band === 1 ? light : band === 4 || band === 5 ? dark : null;
      } else {
        const inset = Math.floor(Math.min(innerWidth / 2 - dx, innerHeight / 2 - dy));
        color = inset % 5 === 0 ? light : inset % 5 === 2 ? dark : null;
      }
      if (color) fill(color, left + 4 + x, top + 4 + y);
    }
  }
}
