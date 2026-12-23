import { describe, expect, it } from 'vitest';
import {
  addBike,
  BIKE_STAGES,
  createWorld,
  DEFAULT_BIKE_TUNING,
  EMPTY_STAGES,
  MAX_BIKE_SPEED_MPS,
  nextSpeed,
  OVER_TOP_DECEL,
  stepPhysics,
  wantedTurnRate,
  type BikeState,
  type PhysicsInput,
  type PhysicsWorld,
} from '../../src/physics/index.js';

const DT = 1 / 30;
const STAGES = { ...EMPTY_STAGES, ...BIKE_STAGES };

interface Ctl {
  throttle?: number;
  brake?: number;
  steer?: number;
}

/** Drives player 0 for some ticks; `ctl` can look at the motorcycle to decide. */
function drive(
  world: PhysicsWorld,
  ticks: number,
  ctl: (bike: BikeState, tick: number) => Ctl,
  speedFactor = 1,
  each?: (bike: BikeState) => void,
): BikeState {
  const bike = world.bikes.get(0)!;
  for (let t = 0; t < ticks; t++) {
    const c = ctl(bike, t);
    const input: PhysicsInput = {
      tick: t,
      dt: DT,
      bikes: [{ player: 0, speedFactor, control: { throttle: c.throttle ?? 0, brake: c.brake ?? 0, steer: c.steer ?? 0, seq: t } }],
      obstacles: [],
      npcCars: [],
      quake: null,
      fall: [],
      standUp: [],
    };
    stepPhysics(world, input, STAGES);
    each?.(bike);
  }
  return bike;
}

function worldWithBike(speed = 0): PhysicsWorld {
  const world = createWorld();
  addBike(world, 0, { x: 0, y: 0, heading: 0 }).speed = speed;
  return world;
}

describe('speed', () => {
  it('the top speed times the speed factor is cut at MAX_BIKE_SPEED_MPS, so no motorcycle passes a barrier', () => {
    const world = worldWithBike();
    world.params = { ...world.params, topSpeed: 60 }; // the admin maximum
    let max = 0;
    drive(world, 30 * 60, () => ({ throttle: 1 }), 3, (b) => (max = Math.max(max, b.speed))); // factor 3: 180 m/s asked
    expect(max).toBeLessThanOrEqual(MAX_BIKE_SPEED_MPS);
    expect(max).toBeGreaterThan(0.9 * MAX_BIKE_SPEED_MPS);
  });

  it('a straight run with full throttle gets close to the top speed and never above it', () => {
    let max = 0;
    const world = worldWithBike();
    world.params = { ...world.params, topSpeed: 15 };
    const bike = drive(world, 30 * 20, () => ({ throttle: 1 }), 1, (b) => (max = Math.max(max, b.speed)));
    expect(bike.speed).toBeGreaterThan(0.9 * 15);
    expect(max).toBeLessThanOrEqual(15);
    expect(bike.x).toBeGreaterThan(200);
    expect(bike.y).toBe(0);
    expect(bike.heading).toBe(0);
  });

  // The small reverse (reverse.test.ts) starts only after the motorcycle has stood for 0.5 s; here the brake is let go at the reverse threshold (0.05 m/s), so this only tests braking from speed.
  it('the brake stops a moving motorcycle without going backwards', () => {
    let lastX = 0;
    let backwards = 0;
    // The brake is let go at 0.05 m/s and there is no wait that could end: the motorcycle does not go backwards at all (the limit is only a safety margin).
    const bike = drive(worldWithBike(15), 30 * 5, (b) => ({ brake: b.speed > 0.05 ? 1 : 0 }), 1, (b) => {
      backwards = Math.max(backwards, lastX - b.x);
      lastX = b.x;
    });
    expect(bike.speed).toBeLessThanOrEqual(0.05);
    expect(bike.speed).toBeGreaterThanOrEqual(-0.1);
    expect(backwards).toBeLessThan(0.005);
    // From 15 m/s the full brake stops in under a second and under 8 m (it was 11 m with the old brake).
    expect(bike.x).toBeLessThan(8);
  });

  it('without throttle the air drag slows the motorcycle down slowly', () => {
    const bike = drive(worldWithBike(10), 30, () => ({}));
    expect(bike.speed).toBeLessThan(10);
    expect(bike.speed).toBeGreaterThan(8);
  });

  it('the speed factor of a player changes the top speed', () => {
    const world = worldWithBike();
    world.params = { ...world.params, topSpeed: 15 };
    const bike = drive(world, 30 * 20, () => ({ throttle: 1 }), 0.5);
    expect(bike.speed).toBeGreaterThan(0.9 * 7.5);
    expect(bike.speed).toBeLessThanOrEqual(7.5);
  });

  it('an accident slow zone brakes the motorcycle down to the cap', () => {
    const world = worldWithBike(15);
    world.surfaceAt = (_x, _y, p) => ({ grip: p.grip, speedCap: 6 });
    const bike = drive(world, 30 * 2, () => ({ throttle: 1 }));
    expect(bike.speed).toBeLessThanOrEqual(6);
    expect(bike.speed).toBeGreaterThan(5.5);
  });
});

describe('steering', () => {
  it('a U turn at low speed fits on the road', () => {
    // Hold about 3 m/s and steer fully right until the heading has turned half a circle.
    const world = worldWithBike(3);
    let turned = 0;
    let last = 0;
    let minY = 0;
    const bike = world.bikes.get(0)!;
    for (let t = 0; t < 30 * 20 && turned < Math.PI; t++) {
      drive(world, 1, (b) => ({ throttle: b.speed < 3 ? 1 : 0, steer: 1 }));
      let d = bike.heading - last;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      turned += -d;
      last = bike.heading;
      minY = Math.min(minY, bike.y);
    }
    expect(turned).toBeGreaterThanOrEqual(Math.PI);
    // Steering right from heading +x goes to -y. The road has 4 lanes of 3.5 m = 14 m.
    expect(minY).toBeLessThan(0);
    expect(-minY).toBeLessThan(7);
  });

  it('turns tight at low speed and wide at high speed', () => {
    const radius = (v: number) => v / Math.abs(wantedTurnRate(v, 1, DEFAULT_BIKE_TUNING));
    expect(radius(2)).toBeLessThan(3);
    expect(radius(12)).toBeGreaterThan(3 * radius(3));
    expect(Math.abs(wantedTurnRate(0, 1, DEFAULT_BIKE_TUNING))).toBe(0);
  });

  it('left and right act the same, and the lean shows the side of the turn', () => {
    const right = drive(worldWithBike(8), 30, () => ({ throttle: 0.5, steer: 1 }));
    const left = drive(worldWithBike(8), 30, () => ({ throttle: 0.5, steer: -1 }));
    expect(right.y).toBeLessThan(0);
    expect(left.y).toBeCloseTo(-right.y, 9);
    expect(left.x).toBeCloseTo(right.x, 9);
    expect(right.lean).toBeGreaterThan(0);
    expect(left.lean).toBeCloseTo(-right.lean, 9);
    expect(Math.abs(right.lean)).toBeLessThanOrEqual(DEFAULT_BIKE_TUNING.maxLean);
  });
});

describe('the motorcycle model', () => {
  it('does not move a fallen motorcycle', () => {
    const world = worldWithBike(10);
    world.bikes.get(0)!.fallen = true;
    const bike = drive(world, 30, () => ({ throttle: 1, steer: 1 }));
    expect([bike.x, bike.y, bike.heading]).toEqual([0, 0, 0]);
  });

  it('gives exactly the same result for the same inputs', () => {
    const ctl = (_b: BikeState, t: number): Ctl => ({ throttle: t % 50 < 30 ? 1 : 0, brake: t % 70 > 60 ? 1 : 0, steer: Math.sin(t / 20) });
    const a = drive(worldWithBike(), 900, ctl);
    const b = drive(worldWithBike(), 900, ctl);
    expect(a).toEqual(b);
  });
});

describe('a turn from the own lane', () => {
  it('nothing brakes for the rider in a turn: with the throttle held the speed does not fall', () => {
    let slowest = 12;
    drive(worldWithBike(12), 45, () => ({ throttle: 1, steer: 1 }), 1, (b) => (slowest = Math.min(slowest, b.speed)));
    expect(slowest).toBeGreaterThanOrEqual(12 - 1e-9);
  });

  it('at a speed for an intersection (10 m/s) a full turn is tight, about 7 m, and does not slide', () => {
    let slid = false;
    let maxTurn = 0;
    drive(worldWithBike(10), 30, () => ({ throttle: 0.15, steer: 1 }), 1, (b) => {
      slid ||= b.sliding;
    });
    const radius = 10 / Math.abs(wantedTurnRate(10, 1, DEFAULT_BIKE_TUNING));
    maxTurn = radius;
    expect(slid).toBe(false);
    expect(maxTurn).toBeLessThan(8); // from the own lane: the lane is 3.5 m wide, the intersection 14 m
    expect(maxTurn).toBeGreaterThan(4);
  });

  it('the tyres give more than grip × g: a turn that a plain tyre could not hold is held', () => {
    const plain = { ...DEFAULT_BIKE_TUNING, lateralBoost: 1 };
    const turn = (tuning: typeof plain) => {
      const world = worldWithBike(10);
      world.tuning = tuning;
      let slid = false;
      drive(world, 30, () => ({ throttle: 0.15, steer: 1 }), 1, (b) => (slid ||= b.sliding));
      return slid;
    };
    expect(turn(plain)).toBe(true); // 10 m/s and full steer need 14.5 m/s²; a plain tyre gives 9.8
    expect(turn(DEFAULT_BIKE_TUNING)).toBe(false);
    expect(DEFAULT_BIKE_TUNING.lateralBoost).toBeGreaterThan(1);
  });

  it('a light steer at speed keeps the speed: lane keeping stays free', () => {
    const bike = drive(worldWithBike(14), 30, () => ({ throttle: 1, steer: 0.3 }));
    expect(bike.speed).toBeGreaterThan(13.5);
  });
});

describe('the brake', () => {
  const stopDistance = (v0: number) => {
    let x0 = 0;
    const bike = drive(worldWithBike(v0), 30 * 6, (b) => ({ brake: b.speed > 0.05 ? 1 : 0 }), 1);
    return bike.x - x0;
  };

  it('stops a fast motorcycle in a few metres: 15 m/s in about 6 m, 30 m/s in about 22 m', () => {
    expect(stopDistance(15)).toBeLessThan(8);
    expect(stopDistance(15)).toBeGreaterThan(4);
    expect(stopDistance(30)).toBeLessThan(26);
    expect(stopDistance(30)).toBeGreaterThan(14);
  });

  it('bites harder the faster it goes: the deceleration at 30 m/s is more than at 5 m/s', () => {
    const decel = (v: number) => (v - nextSpeed(v, 0, 1, 60, null, 1 / 60, DEFAULT_BIKE_TUNING, 0)) * 60;
    expect(decel(30)).toBeGreaterThan(decel(5) + 5);
    expect(decel(5)).toBeGreaterThan(15);
  });

  it('half the brake is about half the deceleration', () => {
    const full = 15 - nextSpeed(15, 0, 1, 60, null, 1 / 60, DEFAULT_BIKE_TUNING, 0);
    const half = 15 - nextSpeed(15, 0, 0.5, 60, null, 1 / 60, DEFAULT_BIKE_TUNING, 0);
    expect(half / full).toBeGreaterThan(0.4);
    expect(half / full).toBeLessThan(0.6);
  });
});

describe('above the top speed', () => {
  const h = 1 / 60;
  it('full throttle stays at the top speed and never slows down', () => {
    let v = 0;
    for (let i = 0; i < 60 * 30; i++) {
      const n = nextSpeed(v, 1, 0, 15, null, h, DEFAULT_BIKE_TUNING, 0);
      expect(n).toBeGreaterThanOrEqual(v);
      v = n;
    }
    expect(v).toBeCloseTo(15, 2);
  });

  it('a lowered top speed is reached by rolling, never faster than OVER_TOP_DECEL, and then held', () => {
    let v = 40;
    for (let i = 0; i < 60 * 20; i++) {
      const n = nextSpeed(v, 1, 0, 15, null, h, DEFAULT_BIKE_TUNING, 0);
      expect((v - n) / h).toBeLessThanOrEqual(OVER_TOP_DECEL + 1e-9);
      expect(n).toBeGreaterThanOrEqual(15);
      v = n;
    }
    expect(v).toBe(15);
  });

  it('the brake still brakes above the top speed', () => {
    expect(40 - nextSpeed(40, 0, 1, 15, null, h, DEFAULT_BIKE_TUNING, 0)).toBeGreaterThan(OVER_TOP_DECEL * h * 5);
  });
});
