// Shared types for the M5-3 map manager.

export const OBSTACLE_TYPES = ['heavy_traffic', 'road_work', 'accident', 'puddle'] as const;
export type ObstacleType = (typeof OBSTACLE_TYPES)[number];

export const MAX_LANE = 4;

export interface HitResult {
  segment: number;
  lane: number;
  /** 0 at node A, 1 at node B. */
  pos: number;
  /** Perpendicular distance from click to segment centre line (metres). */
  distance: number;
  worldX: number;
  worldZ: number;
  /** The junction under the mouse (its node). The segment is then one of its roads, with lane 0 and pos 0 or 1. */
  node?: number;
}

/** What the admin is drawing with the mouse held down: a stretch of one lane. */
export interface DragSpan {
  segment: number;
  lane: number;
  /** Where the press began, 0–1 along the segment. */
  from: number;
  /** Where the mouse is now, 0–1. */
  to: number;
}

export type ToolType =
  | { kind: 'brush'; obstacle: ObstacleType }
  | { kind: 'eraser' }
  | { kind: 'close_road' }
  | { kind: 'obstacle_ahead'; obstacle: ObstacleType }
  | { kind: 'none' };
