/**
 * Mean speed of the NPC cars on each road, for the route planner of M3-3
 * (`RoutePlanner.update(obstacles, roadSpeedsMps)`) and so for the bots of M3-5 (#71).
 *
 *  - Only cars with state 'driving' count. A car hit by a motorcycle stands still for
 *    `hitStopTime` seconds ('stopped') or leaves the road ('offroad'); one such car must not
 *    make the whole road look blocked, or the bots change their route for nothing.
 *  - Cars waiting in a queue are 'driving' with speed 0, so a real jam still shows.
 *  - Cars inside an intersection (edgeId null) are on no road.
 *  - Both directions of a road count together (the planner has one cost per road).
 *  - A road without such a car is not in the map; the planner then uses its free speed.
 *
 * Keys are road ids (the segment ids of contracts/city_plan.json), values m/s.
 * M1 calls it once per tick with the cars of `NpcTraffic.step()` and the same graph.
 */
import type { RoadGraph } from '../graph/types.js';
import type { NpcCarPose } from './types.js';

export function roadSpeeds(graph: Pick<RoadGraph, 'edges'>, cars: readonly NpcCarPose[]): Map<number, number> {
  const sum = new Map<number, { speed: number; n: number }>();
  for (const c of cars) {
    if (c.state !== 'driving' || c.edgeId === null) continue;
    const edge = graph.edges[c.edgeId];
    if (!edge || !Number.isFinite(c.speed)) continue;
    const s = sum.get(edge.roadId) ?? { speed: 0, n: 0 };
    s.speed += c.speed;
    s.n++;
    sum.set(edge.roadId, s);
  }
  const out = new Map<number, number>();
  for (const [road, s] of sum) out.set(road, s.speed / s.n);
  return out;
}
