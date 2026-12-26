// Click-to-segment/lane/pos conversion (M5-3).
// All segments are axis-aligned, so the math is simple projection.

import { NODES, SEGMENTS, segmentToWorld, laneOffset, SEGMENT_LENGTH, type CitySegment } from './city.ts';
import { ROAD_HALF } from './grid-constants.ts';
import type { DragSpan, HitResult } from './types.ts';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Compute the closest-point distance, signed perpendicular offset, and clamped pos. */
function segmentDistance(seg: CitySegment, wx: number, wz: number): { dist: number; signedPerp: number; pos: number } {
  if (seg.dir === 'EW') {
    const rawT = (wx - seg.ax) / SEGMENT_LENGTH;
    const pos = clamp01(rawT);
    const signedPerp = wz - seg.az;
    // Closest-point distance: perpendicular + along-axis overshoot
    const dx = wx - (seg.ax + pos * SEGMENT_LENGTH);
    const dz = signedPerp;
    return { dist: Math.sqrt(dx * dx + dz * dz), signedPerp, pos };
  }
  const rawT = (wz - seg.az) / SEGMENT_LENGTH;
  const pos = clamp01(rawT);
  const signedPerp = seg.ax - wx;
  const dx = wx - seg.ax;
  const dz = wz - (seg.az + pos * SEGMENT_LENGTH);
  return { dist: Math.sqrt(dx * dx + dz * dz), signedPerp, pos };
}

function laneFromOffset(signedPerp: number): number {
  // Find the lane whose centre is closest. Never lane 0: the whole road is a double click.
  let best = 1;
  let bestDist = Infinity;
  for (let lane = 1; lane <= 4; lane++) {
    const d = Math.abs(signedPerp - laneOffset(lane));
    if (d < bestDist) {
      bestDist = d;
      best = lane;
    }
  }
  return best;
}

/**
 * Given a world point, find the nearest road segment, lane, and position.
 * Returns `null` if the point is farther than half the road width from every segment.
 */
export function hitTest(wx: number, wz: number): HitResult | null {
  let bestSeg: CitySegment | undefined;
  let bestDist = Infinity;
  let bestSigned = 0;
  let bestPos = 0;

  for (const seg of SEGMENTS) {
    const { dist, signedPerp, pos } = segmentDistance(seg, wx, wz);
    if (dist < bestDist) {
      bestDist = dist;
      bestSigned = signedPerp;
      bestPos = pos;
      bestSeg = seg;
    }
  }

  if (!bestSeg || bestDist > ROAD_HALF) return null;

  return {
    segment: bestSeg.id,
    lane: laneFromOffset(bestSigned),
    pos: Math.round(bestPos * 100) / 100,
    distance: bestDist,
    worldX: wx,
    worldZ: wz,
  };
}

/** The whole junction under a world point, or null beside the junctions. */
export function junctionAt(wx: number, wz: number): HitResult | null {
  const node = NODES.find((n) => Math.abs(wx - n.x) <= ROAD_HALF && Math.abs(wz - n.z) <= ROAD_HALF);
  if (!node) return null;
  const starts = (seg: CitySegment) => seg.ax === node.x && seg.az === node.z;
  const road = SEGMENTS.find((seg) => starts(seg) || (seg.bx === node.x && seg.bz === node.z))!;
  return { segment: road.id, lane: 0, pos: starts(road) ? 0 : 1, distance: 0, worldX: wx, worldZ: wz, node: node.id };
}

/** Whether an obstacle fills a whole junction (contracts/README.md, Lanes): the whole road, exactly at 0 or 1. */
export function isJunction(obstacle: { lane: number; pos: number }): boolean {
  return obstacle.lane === 0 && (obstacle.pos === 0 || obstacle.pos === 1);
}

/** Where along a segment (0 at node A, 1 at node B) a world point is, by its projection on the road. Clamped. */
export function posOnSegment(segmentId: number, wx: number, wz: number): number {
  const seg = SEGMENTS.find((s) => s.id === segmentId);
  if (!seg) return 0;
  const raw = seg.dir === 'EW' ? (wx - seg.ax) / SEGMENT_LENGTH : (wz - seg.az) / SEGMENT_LENGTH;
  return clamp01(raw);
}

/** The longest obstacle the admin can draw (metres, as M1 checks it) and the shortest drag that counts as a drag. */
export const MAX_DRAW_LENGTH_M = 90;
export const MIN_DRAG_M = 4;

/** Middle and length of a dragged stretch. A drag shorter than `MIN_DRAG_M` is a click: no length. */
export function spanOf(from: number, to: number): { pos: number; length?: number } {
  const metres = Math.min(MAX_DRAW_LENGTH_M, Math.abs(to - from) * SEGMENT_LENGTH);
  if (metres < MIN_DRAG_M) return { pos: from };
  const middle = (from + to) / 2;
  // A stretch longer than the limit is cut around the start of the press, towards where the mouse is.
  const pos = Math.abs(to - from) * SEGMENT_LENGTH > MAX_DRAW_LENGTH_M ? from + Math.sign(to - from) * (MAX_DRAW_LENGTH_M / SEGMENT_LENGTH) / 2 : middle;
  return { pos: Math.round(pos * 1000) / 1000, length: Math.round(metres * 10) / 10 };
}

/** Whether a place on a road is on an obstacle that has a length. Lane 0 is the whole road. */
export function onStretch(
  hit: Pick<HitResult, 'segment' | 'lane' | 'pos'>,
  obstacle: { segment: number; lane: number; pos: number; length?: number },
): boolean {
  return obstacle.length !== undefined && hit.segment === obstacle.segment
    && (obstacle.lane === 0 || hit.lane === 0 || hit.lane === obstacle.lane)
    && Math.abs(hit.pos - obstacle.pos) * SEGMENT_LENGTH <= obstacle.length / 2;
}

/**
 * Keep the preview on the pressed lane, including reverse drags and the server's length cap.
 * On lane 0 (a double click) a press without a drag is the road from junction to junction.
 */
export function dragPreview(span: DragSpan) {
  const { from, to, segment, lane } = span;
  const { pos, length } = spanOf(from, to);
  if (lane === 0 && length === undefined) {
    const half = MAX_DRAW_LENGTH_M / SEGMENT_LENGTH / 2;
    return { point: segmentToWorld(segment, 0, from), start: 0.5 - half, end: 0.5 + half, pos: 0.5, length: MAX_DRAW_LENGTH_M };
  }
  const end = from + Math.sign(to - from) * (length ?? 0) / SEGMENT_LENGTH;
  return { point: segmentToWorld(segment, lane, clamp01(end)), start: from, end, pos, length };
}
