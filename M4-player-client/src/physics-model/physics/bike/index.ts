/** The two stages of the motorcycle model (M3-1). */
import type { PhysicsStages } from '../step.ts';
import { gripAndSliding } from './motion.ts';
import { speedAndSteering } from './model.ts';

export const BIKE_STAGES: Pick<PhysicsStages, 'speedAndSteering' | 'gripAndSliding'> = {
  speedAndSteering,
  gripAndSliding,
};

export { MAX_BIKE_SPEED_MPS, OVER_TOP_DECEL, maxWheelAngle, nextSpeed, wantedTurnRate } from './model.ts';
export { applyGrip, wrapAngle } from './motion.ts';
export { DEFAULT_BIKE_TUNING, G } from './tuning.ts';
export type { BikeTuning } from './tuning.ts';
