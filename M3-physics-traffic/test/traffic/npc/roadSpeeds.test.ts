import { describe, expect, it } from 'vitest';
import { heavyTrafficFromEffect, NpcTraffic, roadSpeeds, type NpcCarPose } from '../../../src/traffic/npc/index.js';
import { makeGridGraph } from '../../fakes/fakeRoadGraph.js';
import { run } from './helpers.js';

const graph = makeGridGraph();
const edgeOf = (road: number, dir = 0) => graph.edges.filter((e) => e.roadId === road)[dir].id;

function car(id: number, edgeId: number | null, speed: number, state: NpcCarPose['state'] = 'driving'): NpcCarPose {
  return { id, x: 0, y: 0, heading: 0, speed, edgeId, lane: 1, length: 4.5, width: 1.8, state };
}

describe('roadSpeeds', () => {
  it('gives the mean speed of the driving cars of each road, both directions together', () => {
    const s = roadSpeeds(graph, [car(1, edgeOf(3, 0), 4), car(2, edgeOf(3, 1), 8), car(3, edgeOf(7), 10)]);
    expect(s.get(3)).toBe(6);
    expect(s.get(7)).toBe(10);
    expect(s.size).toBe(2);
  });

  it('leaves out hit cars, cars off the road and cars inside an intersection', () => {
    const s = roadSpeeds(graph, [
      car(1, edgeOf(5), 0, 'stopped'), // a hit car alone on road 5: the road is not blocked
      car(2, edgeOf(6), 0, 'offroad'),
      car(3, null, 3),
      car(4, edgeOf(8), 9),
      car(5, edgeOf(8), 0, 'stopped'),
    ]);
    expect(s.has(5)).toBe(false);
    expect(s.has(6)).toBe(false);
    expect(s.get(8)).toBe(9);
    expect(s.size).toBe(1);
  });

  it('keeps a real queue: driving cars at speed 0 count', () => {
    const s = roadSpeeds(graph, [car(1, edgeOf(2), 0), car(2, edgeOf(2), 0), car(3, edgeOf(2), 3)]);
    expect(s.get(2)).toBe(1);
  });

  it('shows the heavy traffic road slower than the others in a running city', () => {
    const traffic = new NpcTraffic(graph, { seed: 7, params: { carCount: 30, ...heavyTrafficFromEffect(0.75) } });
    const obstacles = [{ id: 1, type: 'heavyTraffic' as const, roadId: 33 }];
    const heavy: number[] = [];
    const others: number[] = [];
    run(traffic, 60 * 30, () => ({ obstacles }), (out, tick) => {
      if (tick < 10 * 30 || tick % 30) return;
      const s = roadSpeeds(traffic.graph, out.cars);
      if (s.has(33)) heavy.push(s.get(33)!);
      for (const [road, v] of s) if (road !== 33) others.push(v);
    });
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(heavy.length).toBeGreaterThan(20);
    expect(mean(heavy)).toBeLessThan(mean(others) * 0.7);
  });
});
