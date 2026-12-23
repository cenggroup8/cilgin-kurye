/**
 * Fixed values of the motorcycle model. They are not admin parameters (the
 * admin changes top speed and grip, see ../params.ts), but they live here in
 * one place so the test page can tune them.
 */
export interface BikeTuning {
  /** Throttle acceleration at low speed, m/s². It gets smaller near the top speed. */
  accel: number;
  /** Full brake deceleration at low speed, m/s². Also the speed at which a reversing motorcycle is stopped. */
  brake: number;
  /**
   * TAHMİN. The brake bites harder the faster the motorcycle goes: the deceleration is `brake + brakeSpeedGain × speed`
   * (m/s², with the speed in m/s). At 15 m/s about 20 m/s², at 30 m/s about 25. A motorcycle that is fast must stop
   * in a few metres, not in thirty.
   */
  brakeSpeedGain: number;
  /** How hard a motorcycle is slowed down to the speed cap of an accident slow zone, m/s². */
  capBrake: number;
  /** Air drag, 1/s: without throttle the speed falls by drag × speed every second. Full throttle holds the top speed against it. */
  drag: number;
  /** Distance between the wheels, m. */
  wheelbase: number;
  /** Largest front wheel angle at walking speed, radians. Sets the U turn circle. */
  steerLow: number;
  /** Speed where the largest wheel angle is half of steerLow, m/s. */
  steerRefSpeed: number;
  /**
   * TAHMİN. How much side force the tyres give compared with `physics.grip × g`: a turn can be this much
   * tighter at the same speed. 1 is a plain tyre. The rider brakes for a turn by himself; nothing brakes for him.
   * A bigger value lets the motorcycle turn from its own lane at an intersection without a slide.
   */
  lateralBoost: number;
  /** Largest lean angle for drawing, radians. */
  maxLean: number;
  /** TAHMİN. Reverse starts when the brake is held, there is no throttle and the speed is at or below this, m/s. */
  reverseEnterSpeed: number;
  /** TAHMİN. Reverse acceleration with full brake, m/s². */
  reverseAccel: number;
  /** TAHMİN. Largest reverse speed, m/s. Must stay below physics.fall_speed_mps (6), so backing into a wall is never a fall. */
  reverseMax: number;
  /**
   * TAHMİN (proposal of LatifY, to be tried on the demo). The motorcycle must have stood still
   * (brake held, no throttle, speed at or below reverseEnterSpeed) for this long, in seconds,
   * before the reverse starts. A rider who brakes to a stop at the delivery point does not roll back at once.
   */
  reverseWaitS: number;
}

export const DEFAULT_BIKE_TUNING: Readonly<BikeTuning> = {
  accel: 6,
  brake: 16,
  brakeSpeedGain: 0.3,
  capBrake: 10,
  drag: 0.15,
  wheelbase: 1.4,
  steerLow: (35 * Math.PI) / 180,
  steerRefSpeed: 7,
  lateralBoost: 1.6,
  maxLean: (45 * Math.PI) / 180,
  reverseEnterSpeed: 0.05,
  reverseAccel: 3,
  reverseMax: 2.5,
  reverseWaitS: 0.5,
};

/** Gravity, m/s². */
export const G = 9.81;
