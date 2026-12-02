import { describe, expect, it } from 'vitest';
import {
  addBike,
  COLLIDE_STAGES,
  createWorld,
  EMPTY_STAGES,
  stepPhysics,
  type PhysicsInput,
  type PhysicsStages,
} from '../../../src/physics/index.js';
import { CAR_HIT_MIN_MPS } from '../../../src/physics/collide/constants.js';
import type { CarHit, NpcCarPose, NpcState } from '../../../src/traffic/npc/types.js';

/**
 * The push direction of a CarHit (pushX, pushY): from the motorcycle to the car, the contact normal
 * turned round, in M3 axes (x east, y north). The car stands at (0, 0); it is 4.5 m long and 1.8 m wide.
 */
const STAGES: PhysicsStages = { ...EMPTY_STAGES, ...COLLIDE_STAGES };
const HALF_LENGTH = 2.25;
const HALF_WIDTH = 0.9;
const OVERLAP_AT = 0.3; // the centre of the motorcycle is 0.3 m outside of the face: it overlaps by 0.3 m (radius 0.6)

function car(id: number, heading: number, state: NpcState = 'driving'): NpcCarPose {
  return { id, x: 0, y: 0, heading, speed: 0, edgeId: null, lane: 0, length: 4.5, width: 1.8, state };
}

function input(cars: NpcCarPose[]): PhysicsInput {
  return { tick: 0, dt: 1 / 30, bikes: [], obstacles: [], npcCars: cars, quake: null, fall: [], standUp: [], };
}

function hit(x: number, y: number, heading: number, speed: number, cars = [car(7, 0)]): CarHit[] {
  const world = createWorld();
  const bike = addBike(world, 0, { x, y, heading });
  bike.speed = speed;
  return stepPhysics(world, input(cars), STAGES).carHits;
}

const pushOf = (hits: CarHit[]) => [hits[0]!.pushX!, hits[0]!.pushY!];

describe('the push direction of a CarHit', () => {
  it('a motorcycle that hits the front of the car pushes it away from itself (west)', () => {
    const [px, py] = pushOf(hit(HALF_LENGTH + OVERLAP_AT, 0, Math.PI, 8));
    expect(px).toBeCloseTo(-1, 6);
    expect(Math.abs(py!)).toBeLessThan(1e-6);
  });

  it('from the west the push goes east', () => {
    const [px, py] = pushOf(hit(-HALF_LENGTH - OVERLAP_AT, 0, 0, 8));
    expect(px).toBeCloseTo(1, 6);
    expect(Math.abs(py!)).toBeLessThan(1e-6);
  });

  it('from the north (the side of the car) the push goes south', () => {
    const [px, py] = pushOf(hit(0, HALF_WIDTH + OVERLAP_AT, -Math.PI / 2, 8));
    expect(Math.abs(px!)).toBeLessThan(1e-6);
    expect(py).toBeCloseTo(-1, 6);
  });

  it('from the south the push goes north', () => {
    const [px, py] = pushOf(hit(0, -HALF_WIDTH - OVERLAP_AT, Math.PI / 2, 8));
    expect(Math.abs(px!)).toBeLessThan(1e-6);
    expect(py).toBeCloseTo(1, 6);
  });

  it('follows the heading of the car: a car that looks north is hit on its side from the east', () => {
    const [px, py] = pushOf(hit(HALF_WIDTH + OVERLAP_AT, 0, Math.PI, 8, [car(7, Math.PI / 2)]));
    expect(px).toBeCloseTo(-1, 6);
    expect(Math.abs(py!)).toBeLessThan(1e-6);
  });

  it('the direction is a unit vector, also for a hit at a corner', () => {
    const [px, py] = pushOf(hit(HALF_LENGTH + 0.2, HALF_WIDTH + 0.2, (-3 * Math.PI) / 4, 8));
    expect(Math.hypot(px!, py!)).toBeCloseTo(1, 6);
    expect(px).toBeLessThan(0);
    expect(py).toBeLessThan(0);
  });

  it('a slow hit still gives the direction (the fall speed has nothing to do with it)', () => {
    const [px] = pushOf(hit(HALF_LENGTH + OVERLAP_AT, 0, Math.PI, 2));
    expect(px).toBeCloseTo(-1, 6);
  });
});

describe('two hits on the same car in one tick', () => {
  /** In the second substep the motorcycle is put on the other side of the car with another speed. */
  function twoHits(firstSpeed: number, secondSpeed: number): CarHit[] {
    const world = createWorld();
    const bike = addBike(world, 0, { x: HALF_LENGTH + OVERLAP_AT, y: 0, heading: Math.PI });
    bike.speed = firstSpeed;
    const stages: PhysicsStages = {
      ...STAGES,
      carsAndBikes: (ctx) => {
        if (ctx.substep === 1) {
          bike.x = -HALF_LENGTH - OVERLAP_AT;
          bike.y = 0;
          bike.speed = secondSpeed;
          bike.heading = 0;
          bike.fallen = false;
        }
        COLLIDE_STAGES.carsAndBikes(ctx);
      },
    };
    return stepPhysics(world, input([car(7, 0)]), stages).carHits;
  }

  it('the faster hit gives the speed and the direction, in both orders', () => {
    const east = twoHits(6, 3); // first from the east (push west), then slower from the west
    expect(east).toHaveLength(1);
    expect(east[0]!.impactSpeed).toBeCloseTo(6, 9);
    expect(east[0]!.pushX).toBeCloseTo(-1, 6);

    const west = twoHits(3, 6); // first from the east, then faster from the west: push east
    expect(west).toHaveLength(1);
    expect(west[0]!.impactSpeed).toBeCloseTo(6, 9);
    expect(west[0]!.pushX).toBeCloseTo(1, 6);
  });

  it('at the same speed the first hit keeps its direction', () => {
    const out = twoHits(5, 5);
    expect(out).toHaveLength(1);
    expect(out[0]!.impactSpeed).toBeCloseTo(5, 9);
    expect(out[0]!.pushX).toBeCloseTo(-1, 6);
  });

  it('two motorcycles: the faster one gives the direction, and at the same speed the one with the smaller number', () => {
    function pair(speedEast: number, speedWest: number): CarHit[] {
      const world = createWorld();
      const b0 = addBike(world, 0, { x: HALF_LENGTH + OVERLAP_AT, y: 0, heading: Math.PI });
      b0.speed = speedEast;
      const b1 = addBike(world, 1, { x: -HALF_LENGTH - OVERLAP_AT, y: 0, heading: 0 });
      b1.speed = speedWest;
      return stepPhysics(world, input([car(7, 0)]), STAGES).carHits;
    }
    expect(pair(3, 4)[0]!.pushX).toBeCloseTo(1, 6); // the one from the west is faster: pushed east
    expect(pair(4, 3)[0]!.pushX).toBeCloseTo(-1, 6);
    expect(pair(4, 4)[0]!.pushX).toBeCloseTo(-1, 6); // the same speed: player 0 (from the east) stays
    expect(pair(4, 4)).toHaveLength(1);
  });
});

describe('what gives no CarHit still gives none', () => {
  it('a hit below CAR_HIT_MIN_MPS', () => {
    expect(hit(HALF_LENGTH + OVERLAP_AT, 0, Math.PI, CAR_HIT_MIN_MPS / 2)).toEqual([]);
  });

  it('a car that is off the road', () => {
    expect(hit(HALF_LENGTH + OVERLAP_AT, 0, Math.PI, 8, [car(7, 0, 'offroad')])).toEqual([]);
  });

  it('a hit right at the minimum speed does give one', () => {
    expect(hit(HALF_LENGTH + OVERLAP_AT, 0, Math.PI, CAR_HIT_MIN_MPS + 1e-9)).toHaveLength(1);
  });
});
