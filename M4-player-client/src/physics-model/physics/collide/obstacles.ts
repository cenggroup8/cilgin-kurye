/**
 * Where the obstacles of the list stand, and their solid shapes (M3-2, step 4 and 5).
 * Everything here is TAHMİN where the module document and contracts/ do not say it
 * (see constants.ts).
 *
 * `obstacleSites` is the one place that finds the position (edge frame, distance `s`,
 * lane). The solid shapes (road work, accident) and the ground effects (puddle, slow zone
 * of an accident, see surface.ts) both come from it, so their positions cannot differ.
 *
 * - road_work: a barrier across the WHOLE road, both directions (also when a lane is given:
 *   the NPC traffic closes the whole road for road work too, npcTraffic.ts applyObstacles).
 * - accident: solid in the lane it names, a block of one lane wide and one car long; without a
 *   lane the same barrier as road work. Around it there is a slow zone (surface.ts).
 * - puddle: not solid; makes the ground slippery (surface.ts). Wider than a lane, but never on the sidewalk.
 * - heavy_traffic: no site (the traffic part adds slow cars, the physics part does nothing).
 *
 * The sites are made new from the list in every call, so an obstacle that M1 removes from the
 * list is gone in the next tick. The position is found like the NPC traffic does: the edge frame
 * and the distance `s` along the edge (the middle of the road when `s` is missing).
 */
import type { Obstacle } from '../../common/types.ts';
import { edgeFrame, laneOffset } from '../../traffic/graph/laneGeometry.ts';
import type { RoadGraph } from '../../traffic/graph/types.ts';
import type { HitKind } from '../types.ts';
import {
  ACCIDENT_CAR_SPACING_M,
  ACCIDENT_LANE_BLOCK_LENGTH_M,
  ACCIDENT_LANE_BLOCK_WIDTH_M,
  BARRIER_THICKNESS_M,
  JUNCTION_BACK_M,
  PUDDLE_LANE_WIDTH_M,
  ROAD_BLOCK_WIDTH_M,
} from './constants.ts';
import type { Obb } from './shapes.ts';

export interface ObstacleSite {
  /** Id of the obstacle in the list. */
  id: number;
  type: 'roadWork' | 'accident' | 'puddle';
  /** True: across the whole road (road work always; accident and puddle when they have no lane). */
  wholeRoad: boolean;
  /** Centre: on the centre line (whole road) or in the middle of the lane (an outer lane puddle a little further in). */
  x: number;
  y: number;
  /** Direction of the edge the obstacle is measured on, radians. */
  heading: number;
  /** Metres along the road when the admin drew it long; missing: the usual size of the type. */
  length?: number;
  /** The junction that the obstacle fills; `x`, `y` are then its middle. */
  nodeId?: number;
}

/**
 * The sites of road work, accident and puddle, in the order of the list. An obstacle that does not
 * fit the graph (unknown road, an edge of another road, a lane that does not exist, a distance that
 * is not a number or outside the road) gives no site. M1 has checked its list, so this is only a
 * safety net, and the physics step must not throw. No graph: no sites.
 */
export function obstacleSites(obstacles: readonly Obstacle[], graph: RoadGraph | null): ObstacleSite[] {
  if (!graph) return [];
  const sites: ObstacleSite[] = [];
  const junctions = new Set<number>();
  for (const o of obstacles) {
    if (o.type !== 'roadWork' && o.type !== 'accident' && o.type !== 'puddle') continue;
    if (o.nodeId !== undefined) {
      // One site for the whole junction, though the list has an entry for each of its roads.
      const node = graph.nodes[o.nodeId];
      if (!node || junctions.has(o.id)) continue;
      junctions.add(o.id);
      sites.push({ id: o.id, type: o.type, wholeRoad: true, x: node.x, y: node.y, heading: 0, length: 2 * graph.intersectionHalfSize, nodeId: o.nodeId });
      continue;
    }
    const road = graph.roads[o.roadId];
    if (!road) continue;
    const ref =
      o.edgeId !== undefined
        ? graph.edges[o.edgeId]
        : graph.edges.find((e) => e.roadId === o.roadId && e.from === road.a);
    if (!ref || ref.roadId !== o.roadId) continue;

    const frame = edgeFrame(graph, ref);
    const s = o.s ?? frame.length / 2;
    if (!Number.isFinite(s) || s < 0 || s > frame.length) continue;

    const wholeRoad = o.type === 'roadWork' || o.lane === undefined;
    if (wholeRoad) {
      // Across the road, centred on the centre line.
      sites.push({
        id: o.id,
        type: o.type,
        wholeRoad: true,
        x: frame.start.x + frame.dir.x * s,
        y: frame.start.y + frame.dir.y * s,
        heading: frame.heading,
        ...(o.length === undefined ? {} : { length: o.length }),
      });
      continue;
    }
    if (!Number.isInteger(o.lane) || o.lane! < 0 || o.lane! >= frame.lanes) continue;
    let offset = laneOffset(graph, o.lane!);
    // A puddle is wider than its lane: in the outer lane it moves in, so the water stays on the road.
    if (o.type === 'puddle') offset = Math.min(offset, frame.lanes * graph.laneWidth - PUDDLE_LANE_WIDTH_M / 2);
    const x = frame.start.x + frame.dir.x * s + frame.right.x * offset;
    const y = frame.start.y + frame.dir.y * s + frame.right.y * offset;
    sites.push({ id: o.id, type: o.type, wholeRoad: false, x, y, heading: frame.heading, ...(o.length === undefined ? {} : { length: o.length }) });
  }
  return sites;
}

export interface ObstacleShape {
  /** Id of the obstacle in the list. */
  id: number;
  /** 'barrier' for road work, 'obstacle' for an accident (the `with` of the collision event). */
  hit: HitKind;
  box: Obb;
}

/** The block of a closed junction: from building to building, and further on a side without a road. */
function junctionBox(graph: RoadGraph, nodeId: number): Obb {
  const node = graph.nodes[nodeId]!;
  const reach = (dx: number, dy: number) => ROAD_BLOCK_WIDTH_M / 2 + (graph.outgoing(nodeId).some((e) => {
    const to = graph.nodes[e.to]!;
    return (to.x - node.x) * dx + (to.y - node.y) * dy > 0;
  }) ? 0 : JUNCTION_BACK_M);
  const [west, east, south, north] = [reach(-1, 0), reach(1, 0), reach(0, -1), reach(0, 1)];
  return { x: node.x + (east - west) / 2, y: node.y + (north - south) / 2, length: west + east, width: south + north, heading: 0 };
}

/** The solid shapes of the sites (road work and accident), in the order of the list. */
export function obstacleShapes(obstacles: readonly Obstacle[], graph: RoadGraph | null): ObstacleShape[] {
  const shapes: ObstacleShape[] = [];
  for (const site of obstacleSites(obstacles, graph)) {
    if (site.type === 'puddle') continue; // not solid
    const hit: HitKind = site.type === 'roadWork' ? 'barrier' : 'obstacle';
    if (site.nodeId !== undefined) {
      shapes.push({ id: site.id, hit, box: junctionBox(graph!, site.nodeId) });
      continue;
    }
    if (site.wholeRoad) {
      // A drawn road work block is as thick as it is long (a thin one stays thin).
      const length = Math.max(BARRIER_THICKNESS_M, site.length ?? 0);
      shapes.push({ id: site.id, hit, box: { x: site.x, y: site.y, length, width: ROAD_BLOCK_WIDTH_M, heading: site.heading } });
      continue;
    }
    // An accident in a lane: one crashed car, or a row of them along the drawn length.
    const cars = site.length === undefined ? 1 : Math.max(1, Math.round(site.length / ACCIDENT_CAR_SPACING_M));
    for (let i = 0; i < cars; i++) {
      const offset = (i - (cars - 1) / 2) * ACCIDENT_CAR_SPACING_M;
      shapes.push({
        id: site.id,
        hit,
        box: {
          x: site.x + Math.cos(site.heading) * offset,
          y: site.y + Math.sin(site.heading) * offset,
          length: ACCIDENT_LANE_BLOCK_LENGTH_M,
          width: ACCIDENT_LANE_BLOCK_WIDTH_M,
          heading: site.heading,
        },
      });
    }
  }
  return shapes;
}
