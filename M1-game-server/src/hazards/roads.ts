// Road geometry for the hazards code: where a place on a segment is, and which segment is
// nearest to a point. Metres, x east, z south, heading in degrees clockwise from north
// (`contracts/README.md`). No clock and no random numbers.

import { LANE_MAX } from "./estimates.js";
import type { HazardPlan, ObstacleType } from "./estimates.js";

export interface Point2 {
  x: number;
  z: number;
}

interface Road {
  id: number;
  a: Point2;
  b: Point2;
}

export class Roads {
  private readonly roads: Road[] = [];
  /** Width of a lane in metres (`grid.lane_width_m`). */
  readonly laneWidth: number;

  constructor(plan: HazardPlan) {
    const nodes = new Map(plan.nodes.map((n) => [n.id, n]));
    for (const s of plan.segments) {
      const a = nodes.get(s.a);
      const b = nodes.get(s.b);
      if (a && b) this.roads.push({ id: s.id, a: { x: a.x, z: a.z }, b: { x: b.x, z: b.z } });
    }
    this.laneWidth = plan.grid?.lane_width_m ?? 3.5;
  }

  /** Segment numbers, in the order of the plan. */
  get ids(): number[] {
    return this.roads.map((r) => r.id);
  }

  /** The place at `pos` (0-1) on a segment, or undefined for an unknown segment. */
  pointAt(segment: number, pos: number): Point2 | undefined {
    const r = this.roads.find((x) => x.id === segment);
    if (!r) return undefined;
    return { x: r.a.x + (r.b.x - r.a.x) * pos, z: r.a.z + (r.b.z - r.a.z) * pos };
  }

  /** The nearest segment to a point: its number, the distance, `pos` (0-1) of the nearest place, and the side. */
  nearest(p: Point2): { segment: number; distance: number; pos: number; side: number } | undefined {
    let best: { segment: number; distance: number; pos: number; side: number } | undefined;
    for (const r of this.roads) {
      const dx = r.b.x - r.a.x;
      const dz = r.b.z - r.a.z;
      const len2 = dx * dx + dz * dz;
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - r.a.x) * dx + (p.z - r.a.z) * dz) / len2));
      const cx = r.a.x + dx * t;
      const cz = r.a.z + dz * t;
      const distance = Math.hypot(p.x - cx, p.z - cz);
      if (best === undefined || distance < best.distance) {
        // Right-hand side of the direction a -> b, with x east and z south: (-dz, dx).
        const len = Math.sqrt(len2) || 1;
        const side = ((p.x - cx) * -dz + (p.z - cz) * dx) / len;
        best = { segment: r.id, distance, pos: t, side };
      }
    }
    return best;
  }

  /**
   * The lane of an obstacle that stands at a lateral offset. `side` is the offset to the right of
   * the direction of the segment (metres, negative = left). Lanes 1 and 2 drive in the direction of
   * the segment (on its right), 3 and 4 the other way; 1 and 3 are next to the centre line,
   * 2 and 4 at the side of the road (`contracts/README.md`, Lanes).
   */
  laneAt(side: number): number {
    const outer = Math.abs(side) >= this.laneWidth ? 1 : 0;
    return Math.min(LANE_MAX, (side >= 0 ? 1 : 3) + outer);
  }
}

/** Road work and heavy traffic fill the whole road; an accident and a puddle sit in one lane. */
export function wholeRoad(type: ObstacleType): boolean {
  return type === "road_work" || type === "heavy_traffic";
}
