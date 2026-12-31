import { drawPixels } from './pixels';

// Character spritesheets, assembled from parts: legs, then an upper body that
// bobs, then arms. One row per view; facing left reuses the side view, flipped.

export const FRAME_WIDTH = 24;
const PAD = 4; // the parts are 16 wide; the rest is room for vomit
export const FRAME_HEIGHT = 21;

export const VIEWS = ['down', 'up', 'side'] as const;
export type View = (typeof VIEWS)[number];

type Legs = 'stand' | 'stepA' | 'stepB' | 'sit';
interface Pose {
  legs: Legs;
  bob: number; // how far the upper body is shifted down, px
  swing: number; // how far the free hand is shifted down, px
  /** Doubled over, with vomit in one of two drawings, or none. */
  sick?: { stream: 0 | 1 | null };
}

const POSES: Pose[] = [
  // Idle: breathing
  { legs: 'stand', bob: 0, swing: 0 },
  { legs: 'stand', bob: 1, swing: 0 },
  // Walk: step, rise, other step, rise
  { legs: 'stepA', bob: 0, swing: -1 },
  { legs: 'stand', bob: -1, swing: 0 },
  { legs: 'stepB', bob: 0, swing: 1 },
  { legs: 'stand', bob: -1, swing: 0 },
  // Vomiting: heave, then two frames of flow
  { legs: 'stand', bob: 1, swing: 1, sick: { stream: null } },
  { legs: 'stand', bob: 2, swing: 1, sick: { stream: 0 } },
  { legs: 'stand', bob: 2, swing: 0, sick: { stream: 1 } },
  // Sitting: breathing
  { legs: 'sit', bob: 0, swing: 0 },
  { legs: 'sit', bob: 1, swing: 0 },
];
export const IDLE_POSES = [0, 1];
export const WALK_POSES = [2, 3, 4, 5];
export const HEAVE_POSE = 6;
export const SPEW_POSES = [7, 8];
export const SIT_POSES = [9, 10];
export const POSE_COUNT = POSES.length;
export const poseBob = (pose: number) => POSES[pose].bob;

const COLORS = {
  o: '#1a1420',
  // Hat: light, main, shaded, band
  H: '#f27a62',
  h: '#d9483b',
  d: '#a8322f',
  D: '#7d2429',
  // Hair, skin and face
  a: '#6b4226',
  A: '#4e2f1c',
  s: '#f0c090',
  S: '#cf9468',
  w: '#fff8ec',
  e: '#2a1d2e',
  m: '#a85a48',
  // Shirt: light, main, shaded
  B: '#66a5dc',
  b: '#3f7fbf',
  v: '#2d5d94',
  // Belt and buckle, trousers, boots
  l: '#5a3a24',
  g: '#e8c050',
  p: '#3a4a72',
  q: '#2b3654',
  k: '#6b4630',
};

const UPPER: Record<View, string[]> = {
  down: [
    '....oooooooo....',
    '...ohHHhhhhho...',
    '..ohHHhhhhhhdo..',
    '..ohHhhhhhhhdo..',
    '..ohhhhhhhhddo..',
    '..oDDDDDDDDDDo..',
    '.oassssssssssao.',
    '.oasssssssssSao.',
    '.osswessssewsSo.',
    '.osswessssewsSo.',
    '..ossssmmsssSo..',
    '...oSSSSSSSSo...',
    '..obBBbbbbbvvo..',
    '..obBBbbbbbvvo..',
    '..oobbbbbbbvoo..',
    '..ollllggllllo..',
  ],
  up: [
    '....oooooooo....',
    '...ohHHhhhhho...',
    '..ohHHhhhhhhdo..',
    '..ohHhhhhhhhdo..',
    '..ohhhhhhhhddo..',
    '..oDDDDDDDDDDo..',
    '.oaaaaaaaaaaAAo.',
    '.osaaaaaaaaaASo.',
    '.osaaaaaaaaaASo.',
    '..oaaaaaaaaAAo..',
    '..oosaaaaaASoo..',
    '...oSSSSSSSSo...',
    '..obBBbbbbbvvo..',
    '..obBbbbbbbvvo..',
    '..oobbbbbbbvoo..',
    '..ollllllllllo..',
  ],
  side: [
    '....oooooooo....',
    '...ohHHhhhhho...',
    '..ohHHhhhhhhdo..',
    '..ohHhhhhhhhdo..',
    '..ohhhhhhhhhdoo.',
    '..oDDDDDDDDDDdho',
    '..oaaaasssssooo.',
    '..oaaassssssso..',
    '..oaassssswesso.',
    '..oaassssswesoo.',
    '...oassssmmSo...',
    '....oSSSSSSo....',
    '...oBBbbbbvvo...',
    '...oBbbbbbvvo...',
    '...obbbbbbvvo...',
    '...olllllllgo...',
  ],
};

const FRONT_LEGS: Record<Legs, string[]> = {
  stand: [
    '...oppppppqqo...',
    '...oppppppqqo...',
    '...opppooqqqo...',
    '...okkkookkko...',
    '...oooooooooo...',
  ],
  stepA: [
    '...oppppppqqo...',
    '...oppppppqqo...',
    '...okkkooqqqo...',
    '....ooo.okkko...',
    '........ooooo...',
  ],
  stepB: [
    '...oppppppqqo...',
    '...oppppppqqo...',
    '...opppookkko...',
    '...okkko.ooo....',
    '...ooooo........',
  ],
  // Knees towards the viewer
  sit: [
    '..oppppppppqqo..',
    '..oppppooqqqqo..',
    '..oqqqo..oqqqo..',
    '..okkko..okkko..',
    '..ooooo..ooooo..',
  ],
};

const SIDE_LEGS: Record<Legs, string[]> = {
  stand: [
    '....oppppqqo....',
    '....oppppqqo....',
    '....opppqqqo....',
    '....okkkkkkko...',
    '....ooooooooo...',
  ],
  stepA: [
    '....oppppqqo....',
    '...oqqoppppo....',
    '..oqqoo.opppo...',
    '..okko..okkkko..',
    '..oooo..oooooo..',
  ],
  stepB: [
    '....oppppqqo....',
    '...opppoqqqo....',
    '..opppo.oqqqo...',
    '..okkko.okkkko..',
    '..ooooo.oooooo..',
  ],
  sit: [
    '....opppppppo...',
    '....oqqqqqppo...',
    '....ooooooqpo...',
    '.........okkkko.',
    '.........oooooo.',
  ],
};

interface Arm {
  x: number;
  y: number;
  rows: string[];
}

/** The arm that isn't holding the gun. From the side it's hidden behind the body. */
const FREE_ARM: Partial<Record<View, Arm>> = {
  down: { x: 12, y: 12, rows: ['bvo', 'vvo', 'sSo', 'ooo'] },
  up: { x: 1, y: 12, rows: ['oBb', 'obb', 'osS', 'ooo'] },
};
/** Just the sleeve: the hand is drawn with the gun, so that it turns with it. */
const GUN_ARM: Record<View, Arm> = {
  down: { x: 1, y: 12, rows: ['oBb', 'obb', 'obb'] },
  up: { x: 12, y: 12, rows: ['bvo', 'vvo', 'vvo'] },
  side: { x: 6, y: 12, rows: ['BBv...', 'Bbbv..', 'vbbbbv', '.vvvvv'] },
};

type Palette = Partial<Record<keyof typeof COLORS, string>>;

/** Bare heads use the hat's pixels as hair. */
const hair = (light: string, main: string, dark: string): Palette => ({
  H: light,
  h: main,
  d: dark,
  D: main,
  a: main,
  A: dark,
});
const shirt = (light: string, main: string, dark: string): Palette => ({ B: light, b: main, v: dark });

export const VILLAGER_LOOKS: { palette: Palette; hat: boolean }[] = [
  { hat: false, palette: { ...hair('#8a5a38', '#6b4226', '#4e2f1c'), ...shirt('#7fb87a', '#55905a', '#3d6b45') } },
  {
    hat: true, // straw
    palette: {
      ...{ H: '#f2dc98', h: '#d9b866', d: '#b08f48', D: '#8a5a34', a: '#4a3020', A: '#33211a' },
      ...shirt('#b48ad0', '#8a62ab', '#65467f'),
    },
  },
  {
    hat: false,
    palette: {
      ...hair('#4a4048', '#2f2830', '#1f1a22'),
      ...shirt('#f0b060', '#d08a3c', '#a3672a'),
      ...{ s: '#a8714a', S: '#865537', m: '#6b3a30' },
    },
  },
  {
    hat: false,
    palette: {
      ...hair('#d8d4da', '#b0abb6', '#8a8592'),
      ...shirt('#d88a8a', '#b05c60', '#844348'),
      ...{ p: '#5c5a50', q: '#45443c' },
    },
  },
];

/** The side view without a hat brim. */
const BARE_SIDE = UPPER.side.with(4, '..ohhhhhhhhddo..').with(5, '..oDDDDDDDDDDo..');

/** Arms for characters who aren't holding anything, one per side. */
const SECOND_ARM: Record<View, Arm> = {
  down: { x: 1, y: 12, rows: ['oBb', 'obb', 'osS', 'ooo'] },
  up: { x: 12, y: 12, rows: ['bvo', 'vvo', 'sSo', 'ooo'] },
  side: { x: 6, y: 12, rows: ['vBBv', 'vBbv', 'vsSv', '.vv.'] },
};

/** One for each player, so that they can tell who's who. */
export const PLAYER_LOOKS: Partial<typeof COLORS>[] = [
  {},
  // Green hat, orange shirt
  { H: '#8fd672', h: '#4fa84a', d: '#357a3c', D: '#24562e', B: '#f2b266', b: '#d9853b', v: '#a65c28' },
];

export function drawPlayerSheet(ctx: CanvasRenderingContext2D, look: number): void {
  drawSheet(ctx, { ...COLORS, ...PLAYER_LOOKS[look] }, true, true);
}

export function drawVillagerSheet(ctx: CanvasRenderingContext2D, look: number): void {
  const { palette, hat } = VILLAGER_LOOKS[look];
  drawSheet(ctx, { ...COLORS, ...palette }, hat, false);
}

const HEAD_ROWS = 12;
const MOUTH_ROW = 10;

/** Mixes some green into a skin colour. */
function queasy(color: string): string {
  const channel = (i: number, green: number) => {
    const value = parseInt(color.slice(i, i + 2), 16);
    return Math.round(value * 0.6 + green * 0.4).toString(16).padStart(2, '0');
  };
  return `#${channel(1, 0x86)}${channel(3, 0xb8)}${channel(5, 0x4a)}`;
}

const VOMIT = { main: '#a4c639', light: '#dcf088', dark: '#6f8f24' };

function drawVomit(
  pixel: (color: string, x: number, y: number, width?: number) => void,
  view: View,
  frame: 0 | 1,
  headX: number,
  mouthY: number,
): void {
  if (view === 'up') return; // hidden behind them
  if (view === 'down') {
    pixel('#3a1a20', 6, mouthY, 4); // an open mouth
    for (let y = mouthY; y < FRAME_HEIGHT; y++) {
      const wobble = (y + frame * 2) % 4 < 2 ? 0 : 1;
      pixel(VOMIT.dark, 6, y, 4);
      pixel(VOMIT.main, 6 + wobble, y, 3);
      if ((y + frame) % 3 === 0) pixel(VOMIT.light, 7 + wobble, y);
    }
    pixel(VOMIT.main, 4 + frame, FRAME_HEIGHT - 1, 8); // splashing at their feet
    return;
  }
  // From the side, it arcs forwards out of the mouth and down to the ground.
  const mouthX = 10 + headX;
  pixel('#3a1a20', mouthX - 1, mouthY, 3);
  for (let y = mouthY; y < FRAME_HEIGHT; y++) {
    const x = mouthX + 1 + Math.round(Math.sqrt(y - mouthY) * 1.7);
    pixel(VOMIT.dark, x, y, 3);
    pixel(VOMIT.main, x + ((y + frame) % 2), y, 2);
    if ((y + frame * 2) % 3 === 0) pixel(VOMIT.light, x + 1, y);
  }
}

function drawSheet(ctx: CanvasRenderingContext2D, colors: typeof COLORS, hat: boolean, armed: boolean): void {
  VIEWS.forEach((view, row) => {
    POSES.forEach(({ legs, bob, swing, sick }, column) => {
      const palette = sick ? { ...colors, s: queasy(colors.s), S: queasy(colors.S) } : colors;
      const part = (rows: string[], x: number, y: number) =>
        drawPixels(ctx, palette, rows, column * FRAME_WIDTH + PAD + x, row * FRAME_HEIGHT + y);
      part((view === 'side' ? SIDE_LEGS : FRONT_LEGS)[legs], 0, FRAME_HEIGHT - 5);
      const top = 1 + bob; // leaves room to rise by a pixel
      const upper = view === 'side' && !hat ? BARE_SIDE : UPPER[view];
      part(upper.slice(HEAD_ROWS), 0, top + HEAD_ROWS);
      const free = FREE_ARM[view];
      if (free) part(free.rows, free.x, top + free.y + swing);
      if (armed) {
        const gun = GUN_ARM[view];
        part(gun.rows, gun.x, top + gun.y);
      } else {
        // Swings opposite the other arm, or forwards and back when seen from the side.
        const { rows, x, y } = SECOND_ARM[view];
        if (view === 'side') part(rows, x + swing, top + y);
        else part(rows, x, top + y - swing);
      }
      // The head goes on last, since it hangs over the chest when they're sick.
      const headX = sick && view === 'side' ? 2 : 0;
      const headY = top + (sick ? 1 : 0);
      part(upper.slice(0, HEAD_ROWS), headX, headY);
      if (sick && sick.stream !== null) {
        const pixel = (color: string, x: number, y: number, width = 1) => {
          if (y >= FRAME_HEIGHT) return;
          ctx.fillStyle = color;
          ctx.fillRect(column * FRAME_WIDTH + PAD + x, row * FRAME_HEIGHT + y, width, 1);
        };
        drawVomit(pixel, view, sick.stream, headX, headY + MOUTH_ROW);
      }
    });
  });
}
