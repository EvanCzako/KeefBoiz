// How much players can take, and what happens once they can't take any more.

export const PLAYER_MAX_HP = 10; // two per heart

/** From fainting to getting up again, or to the level restarting if nobody's left standing. */
export const FAINT_TICKS = 150;

const HEAL_DELAY = 360; // ticks without being hurt before they start to recover
const HEAL_INTERVAL = 100; // ticks per point after that

export interface Health {
  hp: number;
  /** Ticks since they were last hurt. */
  unhurtTicks: number;
  /** Ticks since they fainted, or 0 if they haven't. */
  faintTicks: number;
}

export const fullHealth = (): Health => ({ hp: PLAYER_MAX_HP, unhurtTicks: 0, faintTicks: 0 });

/** Recovers slowly once they've been out of trouble for a while. */
export function recover(health: Health): void {
  health.unhurtTicks++;
  const healing = health.unhurtTicks - HEAL_DELAY;
  if (health.hp < PLAYER_MAX_HP && healing >= 0 && healing % HEAL_INTERVAL === 0) health.hp++;
}
