import { describe, expect, it } from 'vitest';
import type { Obstacle } from '../../../src/common/types.js';
import { obstacleShapes } from '../../../src/physics/collide/obstacles.js';
import { NpcTraffic, type NpcCarPose } from '../../../src/traffic/npc/index.js';
import { makeGridGraph } from '../../fakes/fakeRoadGraph.js';
import { run } from './helpers.js';

// The admin can draw an obstacle up to 90 m long (M1 `ObstacleEntry.length`). The physics makes it
// solid over that length, so the NPC cars must stop at its near end, not at its middle (#159).
const graph = makeGridGraph({ spacing: 100 }); // roads as long as in the real city
const ROAD = 33;
const FORWARD = graph.edges.find((e) => e.roadId === ROAD && e.from === graph.roads[ROAD].a)!.id;

/** How deep the body of a car is inside a solid box of the physics, m (0 = outside). */
function depth(c: NpcCarPose, box: { x: number; y: number; length: number; width: number; heading: number }): number {
  const dx = c.x - box.x;
  const dy = c.y - box.y;
  const along = Math.abs(dx * Math.cos(box.heading) + dy * Math.sin(box.heading));
  const across = Math.abs(-dx * Math.sin(box.heading) + dy * Math.cos(box.heading));
  if (across > (box.width + c.width) / 2) return 0;
  return Math.max(0, (box.length + c.length) / 2 - along);
}

const cases: [string, Obstacle][] = [
  ['an accident of 40 m in one lane', { id: 1, type: 'accident', roadId: ROAD, edgeId: FORWARD, lane: 0, s: 50, length: 40 }],
  ['road work of 40 m', { id: 1, type: 'roadWork', roadId: ROAD, edgeId: FORWARD, s: 50, length: 40 }],
  ['an accident of the usual size', { id: 1, type: 'accident', roadId: ROAD, edgeId: FORWARD, lane: 0, s: 50 }],
];

describe('long obstacles', () => {
  it.each(cases)('no car drives into %s, and none appears inside it', (_name, obstacle) => {
    for (const seed of [1, 2, 3]) {
      const t = new NpcTraffic(graph, { seed, params: { carCount: 60 } });
      const boxes = obstacleShapes([obstacle], graph).map((s) => s.box);
      let worst = 0;
      let reached = false;
      run(t, 90 * 30, () => ({ obstacles: [obstacle] }), (out) => {
        for (const c of out.cars) {
          for (const b of boxes) {
            worst = Math.max(worst, depth(c, b));
            if (Math.hypot(c.x - b.x, c.y - b.y) < b.length / 2 + 12) reached = true;
          }
        }
      });
      expect(worst, `seed ${seed}: deepest car inside the obstacle, m`).toBeLessThan(0.05);
      if (obstacle.type === 'accident') expect(reached, `seed ${seed}: some car came to it`).toBe(true);
    }
  });

  it('a car under a new long obstacle does not drive on through it: it is taken away', () => {
    const t = new NpcTraffic(graph, { seed: 4, params: { carCount: 100 } });
    let out = run(t, 20 * 30);
    // Any road with a car near its middle: the obstacle is drawn over that car.
    const mid = (c: NpcCarPose) => {
      const f = graph.nodes[graph.edges[c.edgeId!].from];
      return Math.hypot(c.x - f.x, c.y - f.y);
    };
    const car = out.cars.find((c) => c.edgeId !== null && c.speed > 3 && mid(c) > 40 && mid(c) < 60)!;
    const o: Obstacle = { id: 9, type: 'accident', roadId: graph.edges[car.edgeId!].roadId, edgeId: car.edgeId!, lane: car.lane, s: 46, length: 40 };
    const start = { x: car.x, y: car.y };
    let far = 0;
    out = run(t, 10 * 30, () => ({ obstacles: [o] }), (step) => {
      const c = step.cars.find((x) => x.id === car.id);
      if (c) far = Math.max(far, Math.hypot(c.x - start.x, c.y - start.y));
    });
    expect(far).toBeLessThan(1);
    expect(out.cars.some((c) => c.id === car.id)).toBe(false);
  });
});
