import { createRng } from '../sim/rng';
import { drawPixels } from './pixels';

// Everything at server farms: the equipment inside, what's in the yard, and the
// barbed-wire fence. Equipment has several frames, which change slowly.

const OUTLINE = '#0f0b14';
export const RACK_LOOKS = 3;
export const COMPUTER_LOOKS = 2;
export const FARM_FRAMES = 4;

/** `look` is 0 for kinds that only have one. */
export const farmTexture = (kind: string, look: number, frame = 0) => `${kind}-${look}-${frame % FARM_FRAMES}`;

/** Which sides of a piece of fence carry on into another. */
export const FenceSide = { Up: 1, Right: 2, Down: 4, Left: 8 } as const;
const FENCE_SHAPES = 16;
const SIGN = 16; // added to the sides for one with a warning sign on it
const SIGN_EVERY = 10;
const ACROSS = FenceSide.Left | FenceSide.Right;

/** Packs the sides and whether there's a sign into one number. Only straight pieces have signs. */
export const fenceLook = (sides: number, random: number) => sides + (sides === ACROSS && random % SIGN_EVERY === 0 ? SIGN : 0);
export const fenceTexture = (look: number) => `fence-${look}`;
const BASE = 20; // rows down to where a fence going across stands
/** How far below its base the picture of a fence goes, px. */
export const FENCE_HEIGHT = 28;

type Paint = (ctx: CanvasRenderingContext2D) => void;
interface Art {
  key: string;
  width: number;
  height: number;
  paint: Paint;
}

const frames = (kind: string, looks: number, width: number, height: number, draw: (ctx: CanvasRenderingContext2D, look: number, frame: number) => void): Art[] =>
  Array.from({ length: looks * FARM_FRAMES }, (_, i) => {
    const [look, frame] = [Math.floor(i / FARM_FRAMES), i % FARM_FRAMES];
    return { key: farmTexture(kind, look, frame), width, height, paint: (ctx) => draw(ctx, look, frame) };
  });

export const FARM_ART: Art[] = [
  ...frames('serverRack', RACK_LOOKS, 16, 26, drawRack),
  ...frames('mainframe', 1, 16, 26, (ctx, _, frame) => drawMainframe(ctx, frame)),
  ...frames('computer', COMPUTER_LOOKS, 16, 23, drawComputer),
  ...frames('coolingUnit', 1, 16, 19, (ctx, _, frame) => drawCoolingUnit(ctx, frame)),
  { key: 'satelliteDish', width: 20, height: 25, paint: drawDish },
  ...[...Array(FENCE_SHAPES).keys(), ACROSS + SIGN].map((look) => ({
    key: fenceTexture(look),
    width: 16,
    height: FENCE_HEIGHT,
    paint: (ctx: CanvasRenderingContext2D) => drawFence(ctx, look % SIGN, look >= SIGN),
  })),
];

const painter = (ctx: CanvasRenderingContext2D) => (color: string, x: number, y: number, width = 1, height = 1) => {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
};

/** Slim machines stacked in a cabinet, each with a few lights that come and go. */
function drawRack(ctx: CanvasRenderingContext2D, look: number, frame: number): void {
  const fill = painter(ctx);
  const rng = createRng(500 + look);
  const lights = [['#63e6b0', '#63e6b0', '#4fd8e8'], ['#4fd8e8', '#4fd8e8', '#7fa8ff'], ['#63e6b0', '#f0b93a', '#4fd8e8']][look];
  fill(OUTLINE, 0, 0, 16, 26);
  fill('#4c5b6a', 1, 1, 14, 5); // the top
  fill('#6d8091', 1, 1, 14, 1);
  fill('#303b47', 4, 3, 8, 1);
  fill('#151b22', 1, 6, 14, 19);
  fill('#35424f', 1, 6, 1, 19); // the sides of the frame
  fill('#28323d', 14, 6, 1, 19);
  for (let unit = 0; unit < 6; unit++) {
    const y = 7 + unit * 3;
    fill(unit % 3 === look ? '#3a4857' : '#2b3642', 2, y, 12, 2);
    fill('#4d5e6f', 2, y, 12, 1);
    const style = rng();
    if (style < 0.5) for (let x = 3; x < 8; x += 2) fill('#171d24', x, y + 1); // vents
    else fill('#1b232c', 3, y + 1, 5, 1); // drives
    for (let i = 0; i < 3; i++) {
      const color = lights[Math.floor(rng() * 3)];
      const offIn = Math.floor(rng() * (FARM_FRAMES + 2)); // some never go off
      fill(offIn === frame ? '#22303a' : color, 9 + i * 2, y + 1);
    }
  }
}

/** An old-fashioned cabinet with two reels of tape, which turn. */
function drawMainframe(ctx: CanvasRenderingContext2D, frame: number): void {
  const colors = { o: OUTLINE, L: '#efeada', l: '#cbc5ae', d: '#98927d', k: '#2a2d36', t: '#5a4638', T: '#7d6350', w: '#dfe6ea', g: '#63e6b0', r: '#e8685a', b: '#4fd8e8' };
  drawPixels(ctx, colors, [
    'oooooooooooooooo',
    'oLLLLLLLLLLLLLLo',
    'oLlllllllllllldo',
    'oLlllllllllllldo',
    'oddddddddddddddo',
    'oooooooooooooooo',
    'oLlkkkkkkkkkkldo',
    'oLkkttkkkkttkkdo',
    'oLkttttkkttttkdo',
    'oLkttttkkttttkdo',
    'oLkkttkkkkttkkdo',
    'oLlkkkkkkkkkkldo',
    'oLlllllllllllldo',
    'oLlkkkkkkkkkkldo',
    'oLlkkkkkkkkkkldo',
    'oLlllllllllllldo',
    'oLldddddddddlldo',
    'oLlllllllllllldo',
    'oLldddddddddlldo',
    'oLlllllllllllldo',
    'oLldddddddddlldo',
    'oLlllllllllllldo',
    'oLlllllllllllldo',
    'oddddddddddddddo',
    'oooooooooooooooo',
    '.oo..........oo.',
  ]);
  const fill = painter(ctx);
  for (const x of [4, 10]) {
    // A spoke of each reel, turning
    fill(colors.w, x + [0, 1, 1, 0][frame], 8 + [0, 0, 1, 1][frame]);
    fill(colors.T, x + [1, 0, 0, 1][frame], 8 + [1, 1, 0, 0][frame]);
  }
  for (let i = 0; i < 5; i++) fill([colors.g, colors.b, colors.r][i % 3], 4 + i * 2, 13 + ((i + frame) % 2));
}

/** A desk with a monitor on it, and a keyboard in front. */
function drawComputer(ctx: CanvasRenderingContext2D, look: number, frame: number): void {
  const body = look === 0 ? { L: '#e6e2d2', l: '#c0bba8', d: '#8d8876' } : { L: '#6d7c8b', l: '#465361', d: '#2c3641' };
  drawPixels(ctx, { ...body, o: OUTLINE, s: '#0f2630', T: '#8fa0ae', t: '#6a7a88', k: '#3d4955', K: '#dbe5ea' }, [
    '..oooooooooooo..',
    '..oLLLLLLLLLLo..',
    '..oLooooooooLo..',
    '..oLossssssolo..',
    '..oLossssssolo..',
    '..oLossssssolo..',
    '..oLossssssolo..',
    '..oLossssssolo..',
    '..oLooooooooLo..',
    '..ollllllllddo..',
    '..oooooooooooo..',
    'oooooollddoooooo',
    'oTTTToooooooTTTo',
    'oTTTTTTTTTTTTTTo',
    'oTToooooooooTTTo',
    'oTToKKKKKKKoToTo',
    'oTToooooooooTTTo',
    'otttttttttttttto',
    'oooooooooooooooo',
    'oko..........oko',
    'oko..........oko',
    'oko..........oko',
    'ooo..........ooo',
  ]);
  const fill = painter(ctx);
  // Lines of code scrolling up, or a graph going along
  if (look === 0) {
    const widths = [5, 3, 4, 2, 6, 3, 1, 4];
    for (let row = 0; row < 5; row += 2) fill(row === 2 ? '#a9f0c8' : '#4fce90', 5, 3 + row, widths[(row + frame * 2) % widths.length]);
  } else {
    const heights = [1, 2, 4, 3, 2, 3, 5, 2];
    for (let x = 0; x < 6; x++) {
      const height = heights[(x + frame) % heights.length];
      fill('#2c7f92', 5 + x, 8 - height, 1, height);
      fill('#7feaf4', 5 + x, 8 - height);
    }
  }
}

/** A metal box with a big fan in the front. */
function drawCoolingUnit(ctx: CanvasRenderingContext2D, frame: number): void {
  const fill = painter(ctx);
  fill(OUTLINE, 0, 0, 16, 18);
  fill('#c6d2da', 1, 1, 14, 4);
  fill('#e4ecf0', 1, 1, 14, 1);
  fill('#93a0aa', 1, 5, 14, 12);
  fill('#aab7c0', 1, 5, 1, 12);
  fill('#6f7c87', 14, 5, 1, 12);
  for (let x = 4; x < 12; x += 2) fill('#8a98a3', x, 2, 1, 2);
  for (let y = 5; y < 17; y++) {
    for (let x = 2; x < 14; x++) {
      const [dx, dy] = [x + 0.5 - 8, y + 0.5 - 11];
      const distance = Math.hypot(dx, dy);
      if (distance > 5.6) continue;
      const turn = Math.atan2(dy, dx) / (Math.PI * 2) + distance * 0.05 + frame / (FARM_FRAMES * 4) + 1;
      const isBlade = (turn * 4) % 1 < 0.45;
      fill(distance > 4.8 ? '#3d4955' : distance < 1.2 ? '#dbe5ea' : isBlade ? '#71808c' : '#222a33', x, y);
    }
  }
  fill(OUTLINE, 2, 18, 3, 1);
  fill(OUTLINE, 11, 18, 3, 1);
}

/** Tilted up and to the left, on a stand. */
function drawDish(ctx: CanvasRenderingContext2D): void {
  const fill = painter(ctx);
  fill(OUTLINE, 8, 14, 5, 10);
  fill('#7b8894', 9, 14, 3, 9);
  fill('#a9b4bf', 9, 14, 1, 9);
  fill(OUTLINE, 5, 22, 11, 3);
  fill('#5b6673', 6, 22, 9, 2);
  const inDish = (x: number, y: number) => {
    const [dx, dy] = [x + 0.5 - 10, y + 0.5 - 8];
    const [along, across] = [(dx - dy) * 0.707, (dx + dy) * 0.707];
    return Math.hypot(along / 9, across / 6.2);
  };
  for (let y = 0; y < 17; y++) {
    for (let x = 0; x < 20; x++) {
      const edge = inDish(x, y);
      if (edge > 1) continue;
      const shade = (x + y) / 30;
      fill(edge > 0.84 ? OUTLINE : edge > 0.7 ? '#f6fafb' : shade < 0.45 ? '#aebac4' : shade < 0.7 ? '#c9d4db' : '#e2eaee', x, y);
    }
  }
  // The receiver, held out in front
  for (let i = 0; i < 5; i++) fill('#3d4955', 9 - i, 7 - i);
  fill('#e8685a', 4, 2, 2, 2);
}

/** Chain link between posts, with a coil of barbed wire along the top. */
function drawFence(ctx: CanvasRenderingContext2D, sides: number, hasSign: boolean): void {
  const fill = painter(ctx);
  const [wire, shaded, bright, post] = ['#8a96a3', '#5b6673', '#d3dce4', '#a9b4bf'];
  const top = BASE - 14; // of the chain link
  const barb = (x: number, y: number) => {
    fill(bright, x, y - 1);
    fill(bright, x - 1, y);
    fill(bright, x + 1, y);
    fill(bright, x, y + 1);
  };

  /** Side on, from above: just the top edge and the wire along it. */
  const goDown = (from: number, to: number) => {
    fill('rgba(0, 0, 0, 0.28)', 9, from + 14, 3, Math.min(to, FENCE_HEIGHT - 14) - from);
    for (let y = from; y < to; y++) {
      fill(shaded, 7, y);
      fill(y % 2 === 0 ? wire : shaded, 8, y);
      const coil = Math.round(Math.sin((y / 8) * Math.PI * 2) * 2);
      fill(wire, 7 + coil, y);
    }
    for (let y = from + 2; y < to; y++) if (y % 8 === 2) barb(9, y);
  };
  if (sides & FenceSide.Up) goDown(0, top + 1);

  const [left, right] = [sides & FenceSide.Left ? 0 : 8, sides & FenceSide.Right ? 16 : 8];
  if (right > left) {
    fill('rgba(0, 0, 0, 0.28)', left, BASE, right - left, 2);
    for (let y = top; y < BASE; y++) {
      for (let x = left; x < right; x++) {
        if ((x + y) % 4 === 0) fill(wire, x, y);
        else if ((x - y + 32) % 4 === 0) fill(shaded, x, y);
      }
    }
    fill(post, left, top, right - left, 1);
    fill(shaded, left, BASE - 1, right - left, 1);
    for (let x = left; x < right; x++) {
      fill(wire, x, top - 3 + Math.round(Math.sin((x / 8) * Math.PI * 2) * 2));
      fill(shaded, x, top - 3 - Math.round(Math.sin((x / 8) * Math.PI * 2) * 2));
    }
    for (const x of [4, 12]) if (x > left && x < right) barb(x, top - 3);
  }

  if (sides & FenceSide.Down) goDown(top, FENCE_HEIGHT);
  // The post
  fill(OUTLINE, 6, top - 5, 4, BASE - top + 6);
  fill(post, 7, top - 4, 2, BASE - top + 4);
  fill(bright, 7, top - 4, 1, BASE - top + 4);

  if (!hasSign) return;
  drawPixels(ctx, { o: OUTLINE, y: '#f0c33a', k: '#2a2a30' }, ['ooooooooo', 'oyyyykyyo', 'oyyykkyyo', 'oyykkkkyo', 'oyyykkyyo', 'oyyykyyyo', 'ooooooooo'], 4, top + 3);
}
