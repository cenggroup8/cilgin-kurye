/** The collision solver and fall judge (M3-2). Each step of the package fills one more stage. */
import type { PhysicsStages } from '../step.ts';
import { carsAndBikes } from './cars-and-bikes.ts';
import { wallsAndObstacles } from './stages.ts';

export { BIKE_RADIUS_M, OUTER_WALL_MARGIN_M, BARRIER_THICKNESS_M } from './constants.ts';
export { judgeImpact, relativeNormalSpeed } from './fall-judge.ts';
export type { Judgement } from './fall-judge.ts';
export { wallsAndObstacles } from './stages.ts';
export { carsAndBikes } from './cars-and-bikes.ts';
export { colliderSurface } from './surface.ts';
export { obstacleSites, obstacleShapes } from './obstacles.ts';
export type { ObstacleSite, ObstacleShape } from './obstacles.ts';

/** The stages of M3-2 that exist so far. fallCheck stays empty until the next steps. */
export const COLLIDE_STAGES: Pick<PhysicsStages, 'wallsAndObstacles' | 'carsAndBikes'> = { wallsAndObstacles, carsAndBikes };
