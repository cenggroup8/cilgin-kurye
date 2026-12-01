import { describe, expect, it } from 'vitest';
import { NpcTraffic, type NpcCarPose, type TrafficOutput } from '../../../src/traffic/npc/index.js';
import { makeGridGraph } from '../../fakes/fakeRoadGraph.js';
import { DT, run } from './helpers.js';

const graph = makeGridGraph();

/** A city that has run a while, and one car that is on a road (not in an intersection). */
function city(seed: number): { t: NpcTraffic; car: NpcCarPose } {
  const t = new NpcTraffic(graph, { seed, params: { carCount: 30, offroadTime: 3 } });
  const out = run(t, 90);
  const car = out.cars.find((c) => c.edgeId !== null && c.speed > 2)!;
  return { t, car };
}

const poseOf = (out: TrafficOutput, id: number) => out.cars.find((c) => c.id === id)!;

describe('hard hit: a short push in the direction of the hit (#41)', () => {
  it('moves the car 0.1 m per m/s of the hit, in the given direction, over about 0.4 s', () => {
    const { t, car } = city(3);
    // Hit from the south-west: the car is pushed to the north-east.
    let out = run(t, 1, () => ({ carHits: [{ carId: car.id, impactSpeed: 12, pushX: 1, pushY: 1 }] }));
    const start = poseOf(out, car.id);
    expect(start.state).toBe('offroad');
    const moved: number[] = [];
    for (let i = 0; i < 20; i++) {
      out = run(t, 1);
      const p = poseOf(out, car.id);
      moved.push(Math.hypot(p.x - car.x, p.y - car.y));
    }
    const end = poseOf(out, car.id);
    const dx = end.x - car.x;
    const dy = end.y - car.y;
    // 12 m/s -> 1.2 m, along (1, 1) / sqrt(2) (the car moved a little in the tick of the hit).
    expect(Math.hypot(dx, dy)).toBeGreaterThan(1.1);
    expect(Math.hypot(dx, dy)).toBeLessThan(1.6);
    expect(Math.abs(dx - dy)).toBeLessThan(0.5);
    expect(dx).toBeGreaterThan(0);
    // Not at once: after one tick it is still far from the end, and it slows down.
    expect(moved[0]).toBeLessThan(0.6 * moved[19]);
    expect(moved[12]).toBeCloseTo(moved[19], 6); // done after 0.4 s
    expect(moved[1] - moved[0]).toBeGreaterThan(moved[10] - moved[9]);
  });

  it('never moves the car more than 1.5 m, and keeps its heading', () => {
    const { t, car } = city(4);
    let out = run(t, 1, () => ({ carHits: [{ carId: car.id, impactSpeed: 40, pushX: 0, pushY: -3 }] }));
    out = run(t, 30);
    const p = poseOf(out, car.id);
    expect(Math.hypot(p.x - car.x, p.y - car.y)).toBeLessThan(1.5 + car.speed * DT + 0.05);
    expect(p.heading).toBeCloseTo(car.heading, 6);
  });

  it('without a direction pushes the car to its right side', () => {
    const { t, car } = city(5);
    let out = run(t, 1, () => ({ carHits: [{ carId: car.id, impactSpeed: 10 }] }));
    out = run(t, 15);
    const p = poseOf(out, car.id);
    const right = { x: Math.sin(car.heading), y: -Math.cos(car.heading) };
    const side = (p.x - car.x) * right.x + (p.y - car.y) * right.y;
    expect(side).toBeGreaterThan(0.8);
    expect(side).toBeLessThan(1.2);
  });

  it('the car behind in the same lane stops for it until it is removed, it never drives through', () => {
    // Along position of a car on its edge.
    const along = (c: NpcCarPose) => {
      const e = graph.edges[c.edgeId!];
      const a = graph.nodes[e.from];
      const b = graph.nodes[e.to];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      return ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / len;
    };
    let tried = 0;
    for (const seed of [3, 6, 8, 11, 13]) {
      const t = new NpcTraffic(graph, { seed, params: { carCount: 60, offroadTime: 3 } });
      const before = run(t, 120);
      // A car with another car behind it in the same lane, 6–20 m back.
      let pair: { hit: NpcCarPose; behind: NpcCarPose } | null = null;
      for (const c of before.cars) {
        if (c.edgeId === null || c.state !== 'driving') continue;
        const b = before.cars.find(
          (o) => o.id !== c.id && o.edgeId === c.edgeId && o.lane === c.lane && o.state === 'driving' && along(c) - along(o) > 6 && along(c) - along(o) < 20,
        );
        if (b) {
          pair = { hit: c, behind: b };
          break;
        }
      }
      if (!pair) continue;
      tried++;
      let out = run(t, 1, () => ({ carHits: [{ carId: pair!.hit.id, impactSpeed: 8, pushX: 0, pushY: 0 }] }));
      let closest = Infinity;
      for (let i = 0; i < 3 * 30 - 5; i++) {
        out = run(t, 1);
        const hit = poseOf(out, pair.hit.id);
        const b = out.cars.find((c) => c.id === pair!.behind.id);
        if (b) closest = Math.min(closest, Math.hypot(b.x - hit.x, b.y - hit.y));
      }
      // The car behind waits at least a car length away (4.5 m centre to centre).
      expect(closest, `seed ${seed}`).toBeGreaterThan(4.5);
      out = run(t, 10);
      expect(out.cars.find((c) => c.id === pair!.hit.id)).toBeUndefined();
    }
    expect(tried).toBeGreaterThan(2);
  });
});
