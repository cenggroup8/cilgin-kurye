import { PITCH, ROAD_HALF } from './grid-constants.ts';

// Keep each junction fixed. Give the lanes more room by compressing the block
// between the two road edges. The same mapping applies to both axes.
export const ROAD_SCALE = 3;
const DISPLAY_HALF = ROAD_HALF * ROAD_SCALE;

function remap(value: number, from: number, to: number): number {
  const centre = Math.round(value / PITCH) * PITCH;
  const offset = value - centre;
  const distance = Math.abs(offset);
  const mapped = distance <= from
    ? distance * to / from
    : to + (distance - from) * (PITCH / 2 - to) / (PITCH / 2 - from);
  return centre + Math.sign(offset) * mapped;
}

export const project = (metres: number) => remap(metres, ROAD_HALF, DISPLAY_HALF);
export const unproject = (position: number) => remap(position, DISPLAY_HALF, ROAD_HALF);
