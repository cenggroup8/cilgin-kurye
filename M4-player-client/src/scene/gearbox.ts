import { damp } from "./motion.ts";

export const GEAR_TOPS = [0.36, 0.62, 0.79, 0.9, 1] as const;
const MIN_GEAR_S = 0.7;
const DOWN_MARGIN = 0.85;
const IDLE = 0.16;

/** How long a shift lasts: the clutch is in, the power is cut, the revs move to the new gear. */
export const SHIFT_S = 0.26;
/** A downshift blips the throttle: the revs go a little above the new gear first, for this long. */
export const BLIP_S = 0.12;
const BLIP = 0.1;

export type Shift = "up" | "down";

export class Gearbox {
  gear = 1;
  rpm = IDLE;
  load = 0;
  /** Seconds left of the shift that is going on; 0 when no shift. */
  shiftLeft = 0;
  private lastShift: Shift = "up";
  private held = MIN_GEAR_S;

  /** 0 at the start of a shift, 1 when it is over (1 when none is going on). */
  get shiftProgress(): number {
    return this.shiftLeft > 0 ? 1 - this.shiftLeft / SHIFT_S : 1;
  }

  update(speed: number, accel: number, topSpeed: number, dt: number): Shift | null {
    const v = Math.abs(speed);
    const top = Math.max(1, topSpeed);
    let shift: Shift | null = null;
    this.held += dt;
    this.shiftLeft = Math.max(0, this.shiftLeft - dt);
    const high = GEAR_TOPS[this.gear - 1] * top;
    const low = this.gear > 1 ? GEAR_TOPS[this.gear - 2] * top : 0;
    if (this.gear < GEAR_TOPS.length && v > high * 0.97 && accel > -0.5 && this.held >= MIN_GEAR_S) {
      this.gear++;
      this.held = 0;
      shift = "up";
    } else if (this.gear > 1 && v < low * DOWN_MARGIN && this.held >= MIN_GEAR_S * 0.5) {
      this.gear--;
      this.held = 0;
      shift = "down";
    }
    if (shift) {
      this.shiftLeft = SHIFT_S;
      this.lastShift = shift;
    }

    // While the clutch is in the engine has no load: the power is cut, and the revs fall (up) or are blipped (down).
    const shifting = this.shiftLeft > 0;
    const wantedLoad = shifting ? 0 : accel > 0.3 ? 1 : accel < -1 ? 0 : 0.35;
    this.load = damp(this.load, wantedLoad, shifting ? 18 : 10, dt);
    const gLow = this.gear > 1 ? GEAR_TOPS[this.gear - 2] * top * 0.55 : 0;
    const gHigh = GEAR_TOPS[this.gear - 1] * top;
    const band = Math.min(1, Math.max(0, (v - gLow) / Math.max(0.1, gHigh - gLow)));
    const ceiling = this.gear === GEAR_TOPS.length ? 0.5 : 0.66;
    let target = v < 0.3 ? IDLE + this.load * 0.12 : 0.3 + band * ceiling + this.load * 0.04;
    // The blip of a downshift: a little above the new gear, then back to it.
    const sinceShift = SHIFT_S - this.shiftLeft;
    if (this.lastShift === "down" && shifting && sinceShift < BLIP_S) target += BLIP * (1 - sinceShift / BLIP_S);
    // The revs move slowly while shifting (a soft fall, no jump), at the usual quick rate otherwise.
    const rate = shifting ? (this.lastShift === "down" ? 22 : 6.5) : 16;
    this.rpm = damp(this.rpm, Math.min(1, target), rate, dt);
    return shift;
  }
}
