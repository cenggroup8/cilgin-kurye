import type { PhysicsInput } from '../src/physics/index.js';

export const TICK_S = 1 / 30;

export function physicsInput(tick: number, fields: Partial<Omit<PhysicsInput, 'tick' | 'dt'>> = {}): PhysicsInput {
  return {
    tick, dt: TICK_S, bikes: [], obstacles: [], npcCars: [], quake: null,
    fall: [], standUp: [], ...fields,
  };
}
