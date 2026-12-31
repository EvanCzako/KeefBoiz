import { createRng } from './rng';

/** Whether a map is played at night or by day. Even odds, and always the same for a seed. */
export const isNight = (seed: number): boolean => createRng(seed ^ 0xda71)() < 0.5;
