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

/** How long a barrel burns after its first hit before it explodes. More hits set it off sooner. */
export const BARREL_BURN_TICKS = 150;
/** How often the shot that lights a barrel tears a hole in its side, so that it takes off instead of standing there. */
export const PIERCE_CHANCE = 0.3;
/** How a pierced barrel moves. Speeds are in px per tick. */
export const LOOSE_BARREL = {
  thrust: 0.17, // gained per tick, away from the hole
  friction: 0.94,
  bounce: 0.8,
  wobble: 2.4, // how quickly its spin can change
  maxSpin: 8, // radians per second
  radius: 5,
  hitDamage: 1, // to villagers it runs into
};
/** How long a barrel takes to go off after another explosion destroys it. When shot, it's immediate. */
export const BARREL_FUSE_TICKS = 10;

/** The stench cloud from a fish grenade. */
export const GAS = { radius: 46, growTicks: 45, lifeTicks: 460 };
