import type { Layout } from './layout';
import { facingStep, type Facing } from './props';
import { randomInt, type Rng } from './rng';
import { MIN_DIVIDED_SIDE } from './rooms';
import type { Rect } from './structures';
import { isClosedDoor, isOutdoors, Tile, type World } from './world';

// Lanterns on the outside of some houses. Placed after everything but the
// barrels, so that changing them leaves the rest of an existing seed's map alone.

const SCONCE_CHANCE = 0.3; // per house
const LARGE_SCONCE_CHANCE = 0.65;
const SCONCES = [1, 2] as const;
const LARGE_SCONCES = [2, 3] as const;
const SPACING = 5; // tiles, except for a pair either side of the door
const STREET_LAMP_SPACING = 3.5;

interface Spot {
  tx: number;
  ty: number;
  facing: Facing;
  byDoor: boolean;
}

export function hangSconces(world: World, rng: Rng, layout: Layout): void {
  const streetLamps = [...world.props].filter((prop) => prop.kind === 'lamp');
  for (const house of layout.buildings) {
    const isLarge = Math.max(house.width, house.height) >= MIN_DIVIDED_SIDE;
    if (rng() >= (isLarge ? LARGE_SCONCE_CHANCE : SCONCE_CHANCE)) continue;
    const spots = findSpots(world, house).filter(({ tx, ty }) =>
      streetLamps.every((lamp) => Math.hypot(lamp.tx - tx, lamp.ty - ty) >= STREET_LAMP_SPACING),
    );
    const hung: Spot[] = [];
    const [min, max] = isLarge ? LARGE_SCONCES : SCONCES;
    let wanted = randomInt(rng, min, max);
    while (wanted > 0 && spots.length > 0) {
      // Beside the front door is best.
      const byDoor = spots.filter((spot) => spot.byDoor);
      const choices = byDoor.length > 0 ? byDoor : spots;
      const spot = choices[randomInt(rng, 0, choices.length - 1)];
      spots.splice(spots.indexOf(spot), 1);
      const crowded = hung.some(
        (other) => !(spot.byDoor && other.byDoor) && Math.hypot(other.tx - spot.tx, other.ty - spot.ty) < SPACING,
      );
      if (crowded) continue;
      world.addProp('sconce', spot.tx, spot.ty, { facing: spot.facing });
      hung.push(spot);
      wanted--;
    }
  }
}

/** Plain stretches of outer wall with clear ground in front. Leaves out the back, which can't be seen from above. */
function findSpots(world: World, { x, y, width, height }: Rect): Spot[] {
  const spots: Spot[] = [];
  const add = (tx: number, ty: number, facing: Facing) => {
    const tile = world.get(tx, ty);
    if (tile !== Tile.Brick && tile !== Tile.WoodWall) return;
    const { dx, dy } = facingStep(facing);
    if (!isOutdoors(world.get(tx + dx, ty + dy)) || world.propAt(tx + dx, ty + dy)) return;
    // Along the wall, either way
    const byDoor = isClosedDoor(world.get(tx + dy, ty + dx)) || isClosedDoor(world.get(tx - dy, ty - dx));
    spots.push({ tx, ty, facing, byDoor });
  };
  for (let tx = x + 1; tx < x + width - 1; tx++) add(tx, y + height - 1, 'down');
  for (let ty = y + 1; ty < y + height - 1; ty++) {
    add(x, ty, 'left');
    add(x + width - 1, ty, 'right');
  }
  return spots;
}
