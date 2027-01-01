export type WeaponKind = 'fists' | 'gun' | 'rocketLauncher' | 'fishGrenade' | 'chainsaw';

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
  // Neither fired nor thrown: see FISTS.
  fists: { name: 'fists', cooldownTicks: 13, speed: 0, lifeTicks: 0, damage: 1, explosive: false, thrown: false },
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
  // Runs while fire is held, and is thrown by a double tap. These numbers are for throwing it: see CHAINSAW.
  chainsaw: {
    name: 'chainsaw (hold to cut, double tap to throw)',
    cooldownTicks: 60,
    speed: 290,
    lifeTicks: 160,
    damage: 5,
    explosive: false,
    thrown: true,
  },
};

export const FISTS = {
  /** Where along a punch it can land, from the player's centre, px. */
  reach: [4, 8, 12, 15],
  shove: 4, // how far it knocks people back, px
};

export const CHAINSAW = {
  cutTicks: 5, // between cuts while it runs
  damage: 1, // per cut
  /** Where along the blade it cuts, from the player's centre, px. */
  blade: [8, 12, 16, 20],
  doubleTapTicks: 18, // at most, from one press to the next
  friction: 0.97, // speed kept each tick once thrown
  bounce: 0.5,
  restSpeed: 0.6, // px per tick, below which it stops cutting and lies still
  radius: 11, // within which it hits people as it spins past, px
};

/** The order that switching weapons goes through, from the one players start with. */
export const WEAPON_ORDER: WeaponKind[] = ['fists', 'gun', 'rocketLauncher', 'fishGrenade', 'chainsaw'];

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
  hitDamage: 1, // to anyone it runs into
};
/** How long a barrel takes to go off after another explosion destroys it. When shot, it's immediate. */
export const BARREL_FUSE_TICKS = 10;

/** The stench cloud from a fish grenade. */
export const GAS = { radius: 46, growTicks: 45, lifeTicks: 460 };
