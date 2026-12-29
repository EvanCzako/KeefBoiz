export type WeaponKind = 'gun' | 'rocketLauncher' | 'fishGrenade';

interface Weapon {
  name: string;
  cooldownTicks: number;
  speed: number; // px/s
  lifeTicks: number;
  /** Damage to whatever a shot hits directly. Explosive shots only do blast damage. */
  damage: number;
  explosive: boolean;
  /** Thrown weapons slide and bounce, and go off when their time runs out. */
  thrown: boolean;
}

export const WEAPONS: Record<WeaponKind, Weapon> = {
  gun: { name: 'gun', cooldownTicks: 7, speed: 380, lifeTicks: 70, damage: 1, explosive: false, thrown: false },
  rocketLauncher: {
    name: 'rocket launcher',
    cooldownTicks: 48,
    speed: 240,
    lifeTicks: 110,
    damage: 0,
    explosive: true,
    thrown: false,
  },
  fishGrenade: {
    name: 'fish grenade',
    cooldownTicks: 60,
    speed: 230,
    lifeTicks: 80,
    damage: 0,
    explosive: false,
    thrown: true,
  },
};

/** The order that switching weapons goes through. */
export const WEAPON_ORDER: WeaponKind[] = ['gun', 'rocketLauncher', 'fishGrenade'];

/** Damage by distance from the middle of an explosion. */
export const BLAST = { radius: 40, damage: 3, coreRadius: 24, coreDamage: 6 };

/** The stench cloud from a fish grenade. */
export const GAS = { radius: 46, growTicks: 45, lifeTicks: 460 };
