import { describe, expect, it } from "vitest";
import { OBSTACLE_TYPES, SAFE_M, SPAWN_POS_MAX, SPAWN_POS_MIN, TICKS_PER_SECOND, rateParam } from "../src/hazards/estimates.js";
import type { Obstacle, Rng } from "../src/hazards/estimates.js";
import { ObstacleList } from "../src/hazards/obstacles.js";
import { Roads, type Point2 } from "../src/hazards/roads.js";
import { Spawner } from "../src/hazards/spawner.js";
import { SeededRng } from "../src/loop/rng.js";
import { PLAN } from "./delivery-fakes.js";
import { FakeClock, FakeParams } from "./hazards-fakes.js";

function setup(rate: number, riders: readonly Point2[] = [], duration = 30) {
  const params = new FakeParams();
  for (const t of OBSTACLE_TYPES) {
    params.set(rateParam(t), rate);
    params.set(`obstacles.${t}.duration_s`, duration);
  }
  const roads = new Roads(PLAN);
  const list = new ObstacleList({ params, clock: new FakeClock() });
  const spawner = new Spawner({ params, roads, obstacles: list, riders: () => riders });
  return { params, roads, list, spawner };
}

/** Runs the game clock: the spawner first, then the list, like the step 6 of the loop. */
function run(t: ReturnType<typeof setup>, rng: Rng, ticks: number, each?: (added: Obstacle[]) => void): Obstacle[] {
  const all: Obstacle[] = [];
  for (let i = 0; i < ticks; i++) {
    const added = t.spawner.tick(rng);
    all.push(...added);
    each?.(added);
    t.list.tick();
  }
  return all;
}

const seeded = (seed: number): Rng => {
  const r = new SeededRng(seed);
  return { next: () => r.nextFloat() };
};

describe("random obstacles", () => {
  it("rate 0 gives no obstacle at all", () => {
    const t = setup(0);
    expect(run(t, seeded(1), 5000)).toHaveLength(0);
    expect(t.list.version).toBe(0);
  });

  it("takes one random number for each of the four types in every tick, in a fixed order", () => {
    const t = setup(0);
    let draws = 0;
    run(t, { next: () => (draws++, 0.999) }, 100);
    expect(draws).toBe(4 * 100);
  });

  it("the same seed gives the same obstacles, another seed gives other ones", () => {
    const a = run(setup(10), seeded(5), 3000);
    const b = run(setup(10), seeded(5), 3000);
    const c = run(setup(10), seeded(6), 3000);
    expect(a.length).toBeGreaterThan(10);
    expect(b).toStrictEqual(a);
    expect(c).not.toStrictEqual(a);
  });

  it("each type appears about as often as its rate says (per minute, game time)", () => {
    const t = setup(10, [], 5);
    const made = run(t, seeded(3), 20 * 60 * TICKS_PER_SECOND); // 20 minutes: 200 of each type expected
    for (const type of OBSTACLE_TYPES) {
      const n = made.filter((o) => o.type === type).length;
      expect(n, type).toBeGreaterThan(140);
      expect(n, type).toBeLessThan(260);
    }
    expect(made.every((o) => o.source === "random")).toBe(true);
  });

  it("the rate of every type is its own parameter", () => {
    const t = setup(0);
    t.params.set(rateParam("puddle"), 10);
    const made = run(t, seeded(2), 20 * 60 * TICKS_PER_SECOND);
    expect(made.length).toBeGreaterThan(100);
    expect(made.every((o) => o.type === "puddle")).toBe(true);
  });

  it("road work and heavy traffic fill the whole road; accident and puddle take a lane; the place is away from the crossings", () => {
    const made = run(setup(10, [], 5), seeded(4), 20 * 60 * TICKS_PER_SECOND);
    for (const o of made) {
      if (o.type === "road_work" || o.type === "heavy_traffic") expect(o.lane).toBe(0);
      else expect([1, 2, 3, 4]).toContain(o.lane);
      expect(o.segment).toBeGreaterThanOrEqual(0);
      expect(o.segment).toBeLessThan(60);
      expect(o.pos).toBeGreaterThanOrEqual(SPAWN_POS_MIN);
      expect(o.pos).toBeLessThanOrEqual(SPAWN_POS_MAX);
    }
    expect(new Set(made.map((o) => o.segment)).size).toBeGreaterThan(30);
    expect(new Set(made.filter((o) => o.type === "accident").map((o) => o.lane))).toStrictEqual(new Set([1, 2, 3, 4]));
  });

  it("never appears within SAFE_M of a player who rides", () => {
    const riders: Point2[] = [{ x: 250, z: 250 }, { x: 100, z: 0 }, { x: 0, z: 300 }, { x: 410, z: 500 }];
    const t = setup(10, riders);
    const made = run(t, seeded(9), 20 * 60 * TICKS_PER_SECOND);
    expect(made.length).toBeGreaterThan(100);
    for (const o of made) {
      const at = t.roads.pointAt(o.segment, o.pos)!;
      for (const r of riders) expect(Math.hypot(at.x - r.x, at.z - r.z), `${o.type} ${o.segment}`).toBeGreaterThanOrEqual(SAFE_M);
    }
  });

  it("with players all over the roads there is no safe place: nothing appears", () => {
    const t0 = setup(10);
    const everywhere: Point2[] = t0.roads.ids.flatMap((id) => [0, 0.25, 0.5, 0.75, 1].map((p) => t0.roads.pointAt(id, p)!));
    const t = setup(10, everywhere);
    expect(run(t, seeded(9), 20 * 60 * TICKS_PER_SECOND)).toHaveLength(0);
    expect(t.list.version).toBe(0);
  });

  it("looks for another place when the first one is not safe (at most 10 tries)", () => {
    const t0 = setup(10);
    // Everybody stands at the segment 0 and at 59; the others are free
    const riders = [t0.roads.pointAt(0, 0.5)!, t0.roads.pointAt(59, 0.5)!];
    const t = setup(10, riders);
    const made = run(t, seeded(1), 20 * 60 * TICKS_PER_SECOND);
    expect(made.length).toBeGreaterThan(100);
  });

  it("never two active obstacles of the same type on the same segment and lane", () => {
    const t = setup(10, [], 180);
    run(t, seeded(8), 20 * 60 * TICKS_PER_SECOND, () => {
      const keys = t.list.items.map((o) => `${o.type}/${o.segment}/${o.lane}`);
      expect(new Set(keys).size).toBe(keys.length);
    });
    expect(t.list.items.length).toBeGreaterThan(20);
  });

  it("an obstacle goes away after obstacles.<type>.duration_s, and the version goes up with every change", () => {
    const t = setup(0, [], 5);
    t.params.set(rateParam("accident"), 10);
    const rng = seeded(21);
    let first: Obstacle | undefined;
    for (let i = 0; i < 20000 && !first; i++) first = run(t, rng, 1)[0];
    expect(first).toBeDefined();
    expect(t.list.items.map((o) => o.id)).toContain(first!.id);
    const version = t.list.version;
    t.params.set(rateParam("accident"), 0);
    for (let i = 0; i < 5 * TICKS_PER_SECOND - 2; i++) t.list.tick(); // `run` has counted the tick of the spawn already
    expect(t.list.items.map((o) => o.id)).toContain(first!.id);
    t.list.tick();
    expect(t.list.items.map((o) => o.id)).not.toContain(first!.id);
    expect(t.list.version).toBeGreaterThan(version);
  });
});

describe("roads", () => {
  const roads = new Roads(PLAN);

  it("pointAt: the place on a segment, and nothing for an unknown segment", () => {
    expect(roads.pointAt(0, 0.5)).toStrictEqual({ x: 50, z: 0 }); // h_0_0, east, z = 0
    expect(roads.pointAt(30, 0.25)).toStrictEqual({ x: 0, z: 25 }); // v_0_0, south
    expect(roads.pointAt(60, 0.5)).toBeUndefined();
    expect(roads.ids).toHaveLength(60);
  });

  it("nearest: the segment, how far, where on it and on which side", () => {
    const n = roads.nearest({ x: 150, z: 104 })!; // 4 m south of the road z = 100 (h_1_1: from x = 100 to 200)
    expect(n.segment).toBe(6);
    expect(n.distance).toBeCloseTo(4, 9);
    expect(n.pos).toBeCloseTo(0.5, 9);
    expect(n.side).toBeCloseTo(4, 9); // south is the right-hand side when riding east
    expect(roads.nearest({ x: 150, z: 96 })!.side).toBeCloseTo(-4, 9);
  });

  it("laneAt: 1 and 2 on the right of the direction of the segment, 3 and 4 on the left, 1 and 3 next to the centre line", () => {
    expect([0, 1, 3.49].map((s) => roads.laneAt(s))).toStrictEqual([1, 1, 1]);
    expect([3.5, 6].map((s) => roads.laneAt(s))).toStrictEqual([2, 2]);
    expect([-0.5, -3].map((s) => roads.laneAt(s))).toStrictEqual([3, 3]);
    expect([-3.5, -7].map((s) => roads.laneAt(s))).toStrictEqual([4, 4]);
  });
});
