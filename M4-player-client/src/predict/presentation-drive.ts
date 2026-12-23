import { EMPTY_STAGES, type PhysicsStages } from '../physics-model/physics/step.ts';
import type { BikeControl, BikeState } from '../physics-model/physics/types.ts';
import { wrapAngle } from '../physics-model/physics/bike/motion.ts';

/** The presentation only needs a pose that responds to the three control values. */
export function movePresentationBike(bike: BikeState, control: BikeControl, dt: number, topSpeed: number): void {
  const acceleration = 9 * control.throttle - 16 * control.brake - 1.2;
  bike.speed = Math.max(0, Math.min(topSpeed, bike.speed + acceleration * dt));

  const turn = control.steer * Math.min(1, bike.speed / 4);
  bike.heading = wrapAngle(bike.heading - turn * 1.8 * dt);
  bike.x += Math.cos(bike.heading) * bike.speed * dt;
  bike.y += Math.sin(bike.heading) * bike.speed * dt;
  bike.lean = turn * 0.35;
  bike.lastSeq = control.seq;
}

export const PRESENTATION_STAGES: PhysicsStages = {
  ...EMPTY_STAGES,
  speedAndSteering({ world, input, substep, controls }) {
    if (substep !== 0) return;
    for (const [id, { control }] of controls) {
      const bike = world.bikes.get(id);
      if (bike) movePresentationBike(bike, control, input.dt, world.params.topSpeed);
    }
  },
};
