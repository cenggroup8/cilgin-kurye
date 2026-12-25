/**
 * How much the phone draws in one frame. No level limits the frames in a second: only the admin can.
 * The player picks a level in the menu; "auto" starts at the level that fits the device and goes down
 * while the frames come too late.
 */
export type QualityLevel = "low" | "medium" | "high";
export type QualityChoice = "auto" | QualityLevel;

export interface QualityProfile {
  /** Picture pixels per CSS pixel, at most. */
  ratio: number;
  /**
   * `live`: the shadow map is drawn in every frame. `still`: it holds only what stands still and is drawn
   * again after some metres; motorcycles and cars get a soft spot on the ground. `none`: only the spots.
   */
  shadows: "live" | "still" | "none";
  shadowSize: number;
  /** Metres that can be seen; the fog hides the rest and it is not drawn. */
  view: number;
  /** Metres around the player in which the small things are drawn: lamps, traffic lights, benches, bushes, flowers. */
  detail: number;
}

export const QUALITY: Readonly<Record<QualityLevel, Readonly<QualityProfile>>> = {
  high: { ratio: 2, shadows: "live", shadowSize: 2048, view: 520, detail: 200 },
  medium: { ratio: 1.5, shadows: "still", shadowSize: 1024, view: 320, detail: 90 },
  low: { ratio: 1, shadows: "none", shadowSize: 1024, view: 220, detail: 45 },
};

export function qualityChoice(value: string | null | undefined): QualityChoice {
  return value === "low" || value === "medium" || value === "high" ? value : "auto";
}

export interface QualityStep {
  level: QualityLevel;
  ratio: number;
}

/** What "auto" goes through, best first. */
export const AUTO_STEPS: readonly QualityStep[] = [
  { level: "high", ratio: 2 },
  { level: "high", ratio: 1.5 },
  { level: "medium", ratio: 1.5 },
  { level: "medium", ratio: 1.25 },
  { level: "low", ratio: 1 },
];
/** A phone starts here and never goes above it, also when it could: it would only get hot. */
export const PHONE_START = 2;

/** What a game should reach when nobody set a limit. */
const GOOD_FPS = 60;
const SLOW_S = 1.5;
const FAST_S = 8;
const FAST_MAX_S = 120;

export class AutoQuality {
  private readonly best: number;
  private index: number;
  private frameTime = 0;
  private slow = 0;
  private fast = 0;
  private wait = FAST_S;
  private sinceUp = Infinity;

  constructor(phone: boolean) {
    this.best = phone ? PHONE_START : 0;
    this.index = this.best;
  }

  get step(): QualityStep {
    return AUTO_STEPS[this.index]!;
  }

  /** One drawn frame of `dt` seconds, while the admin allows `limit` frames in a second (null: no limit). True: the step changed. */
  frame(dt: number, limit: number | null = null): boolean {
    if (dt <= 0 || dt > 0.25) return false; // a hidden page or a loading pause says nothing about the device
    const target = Math.min(limit ?? GOOD_FPS, GOOD_FPS);
    this.frameTime = this.frameTime === 0 ? dt : this.frameTime + (dt - this.frameTime) * 0.05;
    this.sinceUp += dt;
    const fps = 1 / this.frameTime;
    if (fps < target * 0.8) {
      this.fast = 0;
      this.slow += dt;
      if (this.slow < SLOW_S || this.index === AUTO_STEPS.length - 1) return false;
      // The better step was tried and did not hold: wait longer before the next try, so the picture does not jump back and forth.
      if (this.sinceUp < 20) this.wait = Math.min(FAST_MAX_S, this.wait * 2);
      return this.go(1);
    }
    this.slow = 0;
    if (fps < target * 0.93 || this.index === this.best) return false;
    this.fast += dt;
    if (this.fast < this.wait) return false;
    this.sinceUp = 0;
    return this.go(-1);
  }

  private go(by: number): boolean {
    this.index += by;
    this.slow = this.fast = 0;
    this.frameTime = 0;
    return true;
  }
}
