import { createRng } from '../sim/rng';
import type { PropKind } from '../sim/props';
import { BLANKETS } from './propArt';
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

/** Trash cans, wardrobes, beds and trees have one for each colour they come in, in the order of their textures. */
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
  wardrobe: ([['#87532e', '#a8703f'], ['#6b605b', '#8b7f78']] as const).map((wood) => ({
    sticks: [7, wood],
    chunks: [3, wood],
    specks: [7, ['#b84a4a', '#b84a4a'], ['#5f7fb8', '#5f7fb8'], ['#d8d2c4', '#d8d2c4']], // and some of the clothes
  })),
  fridge: [
    {
      sticks: [2, ['#70808b', '#9fb0ba']],
      chunks: [8, ['#d3dee3', '#f4f8f8'], ['#9fb0ba', '#d3dee3']],
      specks: [8, ['#a9e2fb', '#a9e2fb'], ['#d8574a', '#d8574a'], ['#6fae52', '#6fae52']],
    },
  ],
  ...(() => {
    const beds: Rubble[] = BLANKETS.map(({ l, L }) => ({
      sticks: [4, ...WOOD],
      chunks: [4, [l, L], ['#d8d2c4', '#f4f0e6']],
      specks: [8, ['#f4f0e6', '#f4f0e6'], [l, l]], // feathers
    }));
    return { bed: beds, bedFoot: beds };
  })(),
  ...(() => {
    const porcelain: Shade[] = [['#c3d0d8', '#f4f8f8'], ['#93a5b1', '#dbe5ea']];
    const bath: Rubble[] = [{ chunks: [8, ...porcelain], sticks: [1, ...BRASS], specks: [8, ...porcelain] }];
    return { bath, bathFoot: bath, toilet: [{ chunks: [7, ...porcelain], specks: [8, ...porcelain] }] };
  })(),
  tv: [{ sticks: [3, ...WOOD], chunks: [4, ...WOOD, ['#2b3540', '#5d7488']], specks: [9, ['#a9d8ee', '#a9d8ee'], ['#59656f', '#59656f']] }],
  radio: [{ sticks: [4, ...WOOD], chunks: [2, ['#a8483f', '#d8705e']], specks: [6, ['#d3b67a', '#d3b67a'], ['#59656f', '#59656f']] }],
  outhouse: [{ sticks: [8, ['#7d654a', '#a68a64'], ['#5f4a35', '#7d654a']], chunks: [4, ['#5f4a35', '#7d654a']], specks: [6, ['#7c8a3a', '#7c8a3a']] }],
  ...(() => {
    const bench: Rubble[] = [{ sticks: [6, ['#8a5a36', '#b98150'], ['#6b4428', '#8a5a36']], chunks: [2, ...IRON], specks: [4, ['#b98150', '#b98150']] }];
    return { benchLeft: bench, benchRight: bench, benchTop: bench, benchBottom: bench };
  })(),
  boulder: [{ chunks: [11, ...STONE], specks: [9, ...STONE] }],
  stump: [{ sticks: [5, ['#6b4a2e', '#8a6542']], chunks: [3, ['#b98d5c', '#d9b27c']], specks: [6, ['#d9b27c', '#d9b27c']] }],
  log: [{ sticks: [7, ['#6b4a2e', '#8a6542']], chunks: [3, ['#b98d5c', '#d9b27c']], specks: [6, ['#56704f', '#56704f']] }],
  mushroom: [{ chunks: [2, ['#3f9aa0', '#7fe0d8']], specks: [6, ['#e8f4e8', '#e8f4e8'], ['#7fe0d8', '#7fe0d8']] }],
  reeds: [{}], // these two sink
  lilyPad: [{}],
  barrel: [{ sticks: [2, ['#7a2620', '#c8463a']], chunks: [5, ['#7a2620', '#c8463a'], ['#3a3038', '#5c5058']], specks: [6, ['#f0b93a', '#f0b93a'], ['#2a2128', '#2a2128']] }],
  sconce: [{ sticks: [2, ...IRON], specks: [7, ['#ffd76a', '#ffd76a'], ['#fffbe0', '#fffbe0']] }],
  ...(() => {
    const metal: Shade[] = [['#2f3b48', '#5d7082'], ['#465564', '#8ea6b8']];
    const leds: Shade[] = [['#63e6b0', '#63e6b0'], ['#4fd8e8', '#4fd8e8'], ['#f0b93a', '#f0b93a']];
    const wire: Shade[] = [['#5b6673', '#a9b4bf']];
    const fence: Rubble[] = [{ sticks: [5, ...wire], specks: [6, ...wire] }];
    return {
      serverRack: [{ sticks: [3, ['#2c7f92', '#4fd8e8'], ...metal], chunks: [7, ...metal], specks: [9, ...leds] }],
      mainframe: [{ sticks: [3, ['#3a2f2a', '#6b5648']], chunks: [7, ['#a9a48f', '#d8d3bd'], ...metal], specks: [8, ...leds] }],
      computer: [{ sticks: [3, ...metal], chunks: [4, ['#a9b4bf', '#dbe5ea'], ...metal], specks: [8, ['#a9e2fb', '#a9e2fb'], ...leds] }],
      coolingUnit: [{ sticks: [3, ...metal], chunks: [6, ['#93a0aa', '#c6d2da']], specks: [5, ...metal] }],
      satelliteDish: [{ sticks: [4, ...wire], chunks: [5, ['#b4c0ca', '#eef4f6']], specks: [4, ...wire] }],
      fenceAcross: fence,
      fenceDown: fence,
      fenceCorner: fence,
    };
  })(),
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
