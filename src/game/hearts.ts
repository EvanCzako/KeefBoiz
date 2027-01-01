import { PLAYER_MAX_HP } from '../sim/health';
import { drawPixels } from './pixels';

const HP_PER_HEART = 2;
const HEARTS = PLAYER_MAX_HP / HP_PER_HEART;
const SPACING = 10; // px

const HEART = [
  '.ooo.ooo.',
  'oLllollro',
  'oLlllllro',
  'olllllrro',
  '.olllrro.',
  '..olrro..',
  '...oro...',
  '....o....',
];
const FULL = { o: '#0f0b14', L: '#ffb3a0', l: '#e2504a', r: '#a8322f' };
const EMPTY = { o: '#0f0b14', L: '#4a4152', l: '#372f40', r: '#2b2433' };

let shown = -1;

/** Shows the player's health in the corner of the screen, as hearts that can be half full. */
export function showHearts(hp: number): void {
  if (hp === shown) return;
  shown = hp;
  const canvas = document.getElementById('hearts') as HTMLCanvasElement;
  canvas.width = HEARTS * SPACING; // which clears it too
  canvas.height = HEART.length;
  canvas.setAttribute('aria-label', `Health: ${hp} of ${PLAYER_MAX_HP}`);
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < HEARTS; i++) {
    const halves = Math.max(0, Math.min(HP_PER_HEART, hp - i * HP_PER_HEART));
    const filled = halves === HP_PER_HEART ? 9 : halves === 1 ? 5 : 0; // columns
    drawPixels(ctx, EMPTY, HEART, i * SPACING);
    drawPixels(ctx, FULL, HEART.map((row) => row.slice(0, filled)), i * SPACING);
  }
}
