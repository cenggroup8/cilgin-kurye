/**
 * How far an obstacle reaches along the road, the same as its solid shapes in the physics
 * (physics/collide/obstacles.ts): road work is a block as thick as it was drawn, an accident in a
 * lane is a row of crashed cars. NPC cars stop at the near end of it, not at its middle.
 */
import type { Obstacle } from '../../common/types.js';
import { ACCIDENT_CAR_SPACING_M, ACCIDENT_LANE_BLOCK_LENGTH_M, BARRIER_THICKNESS_M } from '../../physics/collide/constants.js';

/** Half of the solid length of road work or an accident along the road, metres. */
export function obstacleHalfLength(o: Pick<Obstacle, 'type' | 'lane' | 'length'>): number {
  if (o.type === 'roadWork' || o.lane === undefined) return Math.max(BARRIER_THICKNESS_M, o.length ?? 0) / 2;
  const cars = o.length === undefined ? 1 : Math.max(1, Math.round(o.length / ACCIDENT_CAR_SPACING_M));
  return ((cars - 1) * ACCIDENT_CAR_SPACING_M + ACCIDENT_LANE_BLOCK_LENGTH_M) / 2;
}
