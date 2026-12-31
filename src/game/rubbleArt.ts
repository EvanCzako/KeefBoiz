import { createRng } from '../sim/rng';
import type { PropKind } from '../sim/props';
import { SPECIES } from './treeArt';

// What's left on the ground where a prop was destroyed. Purely for show: people
// and bullets pass over it.

const WIDTH = 22;
const HEIGHT = 16;
const VARIANTS = 3;
const SHADOW = '#120e18';

/** Main colour, then its lit edge. */
type Shade = readonly [main: string, light: string];

/** How many pieces of each shape, with the colours to pick from. */
interface Rubble {
  sticks?: [count: number, ...Shade[]];
  chunks?: [count: number, ...Shade[]];
  specks?: [count: number, ...Shade[]];
}

const WOOD: Shade[] = [['#b5793f', '#d69a5e'], ['#8a5730', '#b5793f']];
const STONE: Shade[] = [['#73788c', '#a2a8bd'], ['#5b5f74', '#8b90a5']];
const IRON: Shade[] = [['#4b5566', '#76839a']];
const BRASS: Shade[] = [['#a98a52', '#d3b67a']];

/** Trash cans and trees have one for each colour they come in, in the order of their textures. */
const RUBBLE: Record<PropKind, Rubble[]> = {
  trashCan: ([['#777d8d', '#b4bac6'], ['#4a7557', '#7fae8a']] as const).map((metal) => ({
    sticks: [3, metal],
    chunks: [4, metal],
    specks: [5, metal, ['#8a6a4a', '#8a6a4a'], ['#d8d2c4', '#d8d2c4']], // and some of the trash
  })),
  lamp: [{ sticks: [4, ...IRON], chunks: [2, ...IRON], specks: [9, ['#ffd76a', '#ffd76a'], ['#fffbe0', '#fffbe0']] }],
  bush: [{ sticks: [3, ['#6b4a2e', '#8a6542']], chunks: [4, ['#3a6b3a', '#4f8a43']], specks: [12, ['#4f8a43', '#4f8a43'], ['#7fb85c', '#7fb85c']] }],
  crate: [{ sticks: [6, ['#b9834b', '#d9a566'], ['#8a5c33', '#b9834b']], chunks: [2, ['#8a5c33', '#b9834b']], specks: [5, ['#d9a566', '#d9a566']] }],
  well: [{ sticks: [2, ['#8a5c33', '#b9834b']], chunks: [9, ...STONE, ...STONE, ['#96433b', '#c0614f']], specks: [6, ...STONE] }],
  campfire: [{ sticks: [3, ['#33262a', '#5a4038']], chunks: [4, ...STONE], specks: [9, ['#5c5660', '#5c5660'], ['#8a8490', '#8a8490'], ['#e2542f', '#e2542f']] }],
  table: [{ sticks: [6, ...WOOD], chunks: [3, ...WOOD], specks: [5, WOOD[0]] }],
  chair: [{ sticks: [5, ...WOOD], chunks: [1, ...WOOD], specks: [4, WOOD[0]] }],
  tree: SPECIES.map(({ trunk, leaves: [lit, main, shaded] }) => ({
    sticks: [6, [trunk.main, trunk.light], [trunk.dark, trunk.main]],
    chunks: [5, [main, lit], [shaded, main]],
    specks: [12, [main, lit], [lit, lit]],
  })),
  deadTree: [{ sticks: [8, ['#6a5f5a', '#8c8078'], ['#4a423f', '#6a5f5a']], specks: [6, ['#6a5f5a', '#8c8078']] }],
  floorLamp: [{ sticks: [3, ...BRASS], chunks: [3, ['#d9b878', '#f3d9a0']], specks: [6, ['#fff3c4', '#fff3c4']] }],
};

/** The texture for a destroyed prop. `random` must be the number that picked the prop's own look. */
export function rubbleTexture(kind: PropKind, random: number): string {
  return `rubble-${kind}-${random % RUBBLE[kind].length}-${(random >>> 8) % VARIANTS}`;
}

export const RUBBLE_ART = (Object.keys(RUBBLE) as PropKind[]).flatMap((kind, k) =>
  RUBBLE[kind].flatMap((rubble, look) =>
    Array.from({ length: VARIANTS }, (_, variant) => ({
      key: `rubble-${kind}-${look}-${variant}`,
      width: WIDTH,
      height: HEIGHT,
      paint: (ctx: CanvasRenderingContext2D) => drawRubble(ctx, rubble, 700 + k * 10 + variant),
    })),
  ),
);

function drawRubble(ctx: CanvasRenderingContext2D, { sticks, chunks, specks }: Rubble, seed: number): void {
  const rng = createRng(seed);
  const int = (max: number) => Math.floor(rng() * max);
  const fill = (color: string, x: number, y: number, width = 1, height = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  /** Calls `draw` for each piece, at a random spot in an oval that's thickest in the middle. */
  const scatter = (
    pieces: [number, ...Shade[]] | undefined,
    spread: number,
    draw: (x: number, y: number, shade: Shade) => void,
  ) => {
    if (!pieces) return;
    const [count, ...shades] = pieces;
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const distance = Math.sqrt(rng()) * spread;
      const x = Math.round(WIDTH / 2 + Math.cos(angle) * distance * (WIDTH / 2));
      const y = Math.round(HEIGHT / 2 + Math.sin(angle) * distance * (HEIGHT / 2));
      draw(x, y, shades[int(shades.length)]);
    }
  };

  scatter(specks, 0.9, (x, y, [main]) => fill(main, x, y));
  scatter(chunks, 0.65, (x, y, [main, light]) => {
    const width = 2 + int(3);
    fill(SHADOW, x - 1, y, width + 2, 3);
    fill(main, x, y, width, 2);
    fill(light, x, y, width - 1, 1);
  });
  scatter(sticks, 0.55, (x, y, [main, light]) => {
    const length = 4 + int(4);
    const slope = [-1, -0.5, 0, 0, 0.5, 1][int(6)];
    const at = (i: number) => [x - Math.floor(length / 2) + i, y + Math.round((i - length / 2) * slope)] as const;
    for (let i = 0; i < length; i++) fill(SHADOW, at(i)[0], at(i)[1] + 1, 1, 2);
    for (let i = 0; i < length; i++) {
      fill(light, ...at(i));
      fill(main, at(i)[0], at(i)[1] + 1);
    }
  });
}
