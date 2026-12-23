import { describe, expect, it } from 'vitest';
import type { Obstacle } from '../../../src/common/types.js';
import { NpcTraffic } from '../../../src/traffic/npc/index.js';
import { makeGridGraph } from '../../fakes/fakeRoadGraph.js';
import { run } from './helpers.js';

const graph = makeGridGraph({ spacing: 100 }); // roads as long as in the real city

describe('a road that closes while cars are on their way to it (#159)', () => {
  it('only a car in the crossing, or too close to stop, still drives onto it', () => {
    const roads = [3, 8, 14, 20, 25, 33, 40, 47, 54];
    const closed = new Set(roads);
    const obstacles: Obstacle[] = roads.map((roadId, i) => ({ id: i + 1, type: 'roadWork', roadId }));
    const roadOf = (edgeId: number) => graph.edges[edgeId].roadId;
    const lengthOf = (edgeId: number) => {
      const e = graph.edges[edgeId];
      return Math.hypot(graph.nodes[e.to].x - graph.nodes[e.from].x, graph.nodes[e.to].y - graph.nodes[e.from].y);
    };
    let onTheWay = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const t = new NpcTraffic(graph, { seed, params: { carCount: 60 } });
      const before = run(t, 20 * 30);
      const mayEnter = new Set<number>();
      for (const c of before.cars) {
        if (c.edgeId === null || closed.has(roadOf(c.edgeId))) {
          mayEnter.add(c.id);
          continue;
        }
        const e = graph.edges[c.edgeId];
        const from = graph.nodes[e.from];
        const toLine = lengthOf(c.edgeId) - graph.intersectionHalfSize - Math.hypot(c.x - from.x, c.y - from.y) - c.length / 2;
        if (toLine < (c.speed * c.speed) / 12 + 0.6) mayEnter.add(c.id); // 6 m/s², and one tick more
        else if (toLine < 30) onTheWay++;
      }
      run(t, 8 * 30, () => ({ obstacles }), (out, tick) => {
        for (const c of out.cars) {
          if (c.edgeId === null || !closed.has(roadOf(c.edgeId))) continue;
          expect(mayEnter.has(c.id), `seed ${seed}: car ${c.id} on closed road ${roadOf(c.edgeId)} after ${(tick / 30).toFixed(1)} s`).toBe(true);
        }
      });
    }
    expect(onTheWay).toBeGreaterThan(15); // the case really happens
  });

  it('a car does not wait at the crossing for a lane that a long accident fills: it takes another road', () => {
    // 90 m of crashed cars, the longest the admin can draw: they start right at the crossing.
    const obstacles: Obstacle[] = [8, 14, 20, 33, 40, 47].map((roadId, i) => ({
      id: i + 1, type: 'accident', roadId, edgeId: graph.edges.find((e) => e.roadId === roadId)!.id, lane: 0, s: 43, length: 90,
    }));
    for (let seed = 1; seed <= 4; seed++) {
      const t = new NpcTraffic(graph, { seed, params: { carCount: 60 } });
      const out = run(t, 20 * 30, () => ({ obstacles }));
      const early = out.metrics.stuckRemovals; // the cars that were already in front of it
      expect(run(t, 60 * 30, () => ({ obstacles })).metrics.stuckRemovals - early, `seed ${seed}`).toBe(0);
    }
  });
});
