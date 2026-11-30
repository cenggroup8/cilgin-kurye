/**
 * Placeholder bike physics.
 *
 * This will be replaced by the real M3 physics code once it is ready.
 * It models a simple 2-D motorcycle: throttle accelerates, brake
 * decelerates, steer turns, and the bike moves along its facing direction.
 */

import type { BikeState, Control } from "./types.ts";

export const MAX_SPEED = 15;
const ACCELERATION = 9;
const BRAKE_DECEL = 10;
const DRAG = 0.15;
const WHEEL_MAX = (35 * Math.PI) / 180;
const WHEEL_REF_SPEED = 5;
const WHEELBASE = 1.4;
const G = 9.81;

export function turnRate(speed: number, steer: number): number {
  const wheel = steer * WHEEL_MAX / (1 + (speed / WHEEL_REF_SPEED) ** 2);
  return (speed * Math.tan(wheel)) / WHEELBASE;
}

export function leanOf(speed: number, steer: number): number {
  return Math.atan((speed * turnRate(speed, steer)) / G);
}

/** Advance a bike state by dt seconds under the given control. */
export function stepBike(state: BikeState, control: Control, dt: number): BikeState {
  if (state.fallen || state.paused) {
    return state;
  }

  const drive = control.throttle * ACCELERATION * Math.max(0, 1 - state.speed / MAX_SPEED);
  const drag = control.throttle > 0 ? 0 : DRAG * state.speed + 0.6;
  const acceleration = drive - control.brake * BRAKE_DECEL - drag;
  const speed = Math.max(0, Math.min(MAX_SPEED, state.speed + acceleration * dt));

  // steering (only when moving)
  let angle = state.angle;
  if (Math.abs(speed) > 0.1) {
    // World heading turns clockwise for right input, but this angle turns the other way.
    angle -= turnRate(speed, control.steer) * dt;
  }

  // position
  const x = state.x + Math.sin(angle) * speed * dt;
  const z = state.z + Math.cos(angle) * speed * dt;

  return { x, z, angle, speed, fallen: false, paused: false };
}

/** Create a default bike state at the origin. */
export function defaultBikeState(): BikeState {
  return { x: 0, z: 0, angle: 0, speed: 0, fallen: false, paused: false };
}
