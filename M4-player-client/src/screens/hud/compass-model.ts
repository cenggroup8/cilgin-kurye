// The compass arrow: which way must the player turn to face the target. No DOM.
//
// One rule only, the one of `contracts/README.md` (Coordinates): metres, x to
// the east, z to the south, heading in degrees clockwise from north. Poses
// from other modules are changed to this rule in `compass-source.ts`.
//
// The compass shows a direction and nothing else. It gives no distance and no
// road (requirement R5): the player must look at the board.

export interface CompassSelf {
  x: number;
  z: number;
  /** Degrees, clockwise from north. */
  headingDeg: number;
}

export interface CompassTarget {
  x: number;
  z: number;
}

/** A target closer than this (metres) gives no arrow: the player is there. */
export const MIN_TARGET_DISTANCE_M = 1;

const DEG = 180 / Math.PI;

/** Keeps an angle in [-180, 180). Exactly behind is -180. */
function wrapSigned(degrees: number): number {
  const wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * The angle of the arrow in degrees, in [-180, 180): 0 = the target is straight
 * ahead, positive = to the right (clockwise), -180 = straight behind.
 * Returns null when the target is closer than 1 m or a number is not finite.
 */
export function compassAngle(self: CompassSelf, target: CompassTarget): number | null {
  const { x, z, headingDeg } = self;
  if (![x, z, headingDeg, target.x, target.z].every((v) => typeof v === "number" && Number.isFinite(v))) {
    return null;
  }
  const dx = target.x - x;
  const dz = target.z - z;
  if (Math.hypot(dx, dz) < MIN_TARGET_DISTANCE_M) return null;
  // North is -z, so the bearing from north, clockwise, is atan2(east, north).
  const bearingDeg = Math.atan2(dx, -dz) * DEG;
  return wrapSigned(bearingDeg - headingDeg);
}

/** How fast the arrow follows the real angle: the part of the way that is covered in one second is 1 - e^-RATE. */
export const SMOOTH_RATE_PER_S = 10;

/** An angle moves less than this (degrees) from its target: it is the target. */
const SNAP_DEG = 0.05;

/**
 * Moves the shown angle (degrees) toward the real angle by the shortest way, so the arrow
 * does not jump at -180 / 180 and turns smoothly when the target changes. The step
 * depends on `dtSeconds` (the time since the last frame), not on the frame rate.
 * The result is in [-180, 180). A `dtSeconds` that is 0, negative or not a number does
 * not move the arrow; a shown angle that is not finite becomes the target.
 */
export function smoothAngle(shown: number, target: number, dtSeconds: number): number {
  if (!Number.isFinite(target)) return shown;
  if (!Number.isFinite(shown)) return wrapSigned(target);
  const delta = wrapSigned(target - shown);
  if (!(typeof dtSeconds === "number" && dtSeconds > 0) || !Number.isFinite(dtSeconds)) return wrapSigned(shown);
  if (Math.abs(delta) < SNAP_DEG) return wrapSigned(target);
  return wrapSigned(shown + delta * (1 - Math.exp(-SMOOTH_RATE_PER_S * dtSeconds)));
}
