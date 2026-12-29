import { randomInt, type Rng } from './rng';

/** How a person is coping with bad smells. Players and npcs both have one. */
export interface Sickness {
  /** Time until they feel better, counting from their last breath of gas. */
  nauseaTicks: number;
  /** Time left in the current bout of vomiting, or 0. */
  retchTicks: number;
  ticksUntilRetch: number;
  /** Time spent in gas since it last did damage. */
  gasTicks: number;
}

export const RETCH_TICKS = 62;
/** Vomit flows while retchTicks is between these; before and after, they just double over. */
export const SPEW_FROM = 46;
export const SPEW_UNTIL = 12;

const NAUSEA_TICKS = 260;
const FIRST_RETCH_DELAY = [10, 35] as const;
const NEXT_RETCH_DELAY = [45, 100] as const;
const GAS_DAMAGE_INTERVAL = 50;

export const healthy = (): Sickness => ({ nauseaTicks: 0, retchTicks: 0, ticksUntilRetch: 0, gasTicks: 0 });

/** Advances one tick, and says what happened during it. */
export function stepSickness(s: Sickness, inGas: boolean, rng: Rng): { vomited: boolean; hurt: boolean } {
  let hurt = false;
  if (inGas) {
    if (s.nauseaTicks === 0) s.ticksUntilRetch = randomInt(rng, ...FIRST_RETCH_DELAY);
    s.nauseaTicks = NAUSEA_TICKS;
    if (++s.gasTicks >= GAS_DAMAGE_INTERVAL) {
      s.gasTicks = 0;
      hurt = true;
    }
  } else if (s.nauseaTicks > 0) {
    s.nauseaTicks--;
  }

  let vomited = false;
  if (s.retchTicks > 0) {
    s.retchTicks--;
    vomited = s.retchTicks === SPEW_FROM;
    if (vomited) hurt = true; // so running out of the gas isn't a complete escape
    if (s.retchTicks === 0) s.ticksUntilRetch = randomInt(rng, ...NEXT_RETCH_DELAY);
  } else if (s.nauseaTicks > 0 && --s.ticksUntilRetch <= 0) {
    s.retchTicks = RETCH_TICKS;
  }
  return { vomited, hurt };
}
