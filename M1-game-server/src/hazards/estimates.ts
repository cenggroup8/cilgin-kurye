// TAHMİN, M1-1 ve contracts gelince değişecek.
//
// Everything in this file is a guess. The other M1 parts and `contracts/` do not
// say these things yet, so the hazards code reads them from this one file and
// nowhere else. When M1-1 (world state, tick, seeded random numbers) and the
// M1-M3 physics messages in `contracts/` exist, replace this file.
//
// What is guessed, and where it comes from:
//   - Names of the four obstacle types and of the parameters: PR #61 (M1-5).
//   - `ClockSource` is the `clockRunning` getter of `Match` in PR #59 (M1-2).
//   - `ParamSource` is `get(name)` of `ParamRegistry` in PR #61.
//   - Segment count 60 and the player count 8: `contracts/` (PR #62) and v2.1.
//   - Lanes: contracts/README.md (PR #62, Lanes). 0 = the whole road; 1 and 2 drive in the direction of the segment (h_r_c east, v_r_c south), 3 and 4 the other way; 1 and 3 are next to the centre line. M3 (PR #65, contract.ts) converts at its own border.
//   - 30 ticks per second: v2.1 section 5.5 (M1-1 will own the constant).
//   - The fall event and the stand up request are only a player number. The real
//     physics messages are not written (issue #29).
//
// Files in `src/hazards/` import only from here for these things.

export const TICKS_PER_SECOND = 30;

export const PLAYER_COUNT = 8;

/** Road segments of the city plan, numbered 0-59 (`contracts/README.md`). */
export const SEGMENT_COUNT = 60;

/** Highest lane number (contracts/README.md, Lanes). 0 means the whole road. */
export const LANE_MAX = 4;

/** The longest obstacle the admin can draw, metres (a segment is 100 m long). */
export const MAX_OBSTACLE_LENGTH_M = 90;

/**
 * How far an obstacle without a length reaches along the road, metres: the sizes M3 gives it
 * (physics/collide/constants.ts). Heavy traffic is always the whole road.
 */
export const USUAL_LENGTH_M: Readonly<Record<(typeof OBSTACLE_TYPES)[number], number>> = {
  heavy_traffic: MAX_OBSTACLE_LENGTH_M, road_work: 1, accident: 4.5, puddle: 26,
};

/** Length of a road segment, metres (`contracts/city_plan.json`). */
export const SEGMENT_LENGTH_M = 100;

/**
 * The most obstacles at one time. Every phone gets the whole list 30 times per second (about 75 bytes each),
 * so without an end a busy admin slows the game down for everybody. Enough for every road and every junction.
 * The phone has room to draw this many (M4 scene/obstacles.ts, CAPACITY).
 */
export const MAX_OBSTACLES = 120;

export const OBSTACLE_TYPES = ["heavy_traffic", "road_work", "accident", "puddle"] as const;
export type ObstacleType = (typeof OBSTACLE_TYPES)[number];

/** Who made the obstacle: the admin, the random spawner, or an earthquake. */
export type ObstacleSource = "admin" | "random" | "quake";

/** One entry of the obstacle list. */
export interface Obstacle {
  readonly id: number;
  readonly type: ObstacleType;
  /** Road segment 0-59. */
  readonly segment: number;
  readonly lane: number;
  /** Position along the segment, 0-1. For an obstacle with a length: the middle of it. */
  readonly pos: number;
  /**
   * How far the obstacle reaches along the road, in metres, when the admin drew it long (a puddle that long,
   * a road work zone, a line of crashed cars). Absent: the usual size of its type.
   */
  readonly length?: number;
  readonly source: ObstacleSource;
  /**
   * End time in obstacle ticks: ticks of the running game clock, so a pause is
   * not counted. Compare with `ObstacleList.ticks`.
   */
  readonly endTick: number;
}

/** Same shape as `Result` in `src/admin/admin.ts` (PR #61). */
export type Result = { ok: true } | { ok: false; error: string };

/** A `Result` that also gives the id of the new obstacle. */
export type AddResult = { ok: true; id: number } | { ok: false; error: string };

/** The part of `ParamRegistry` (PR #61) that the hazards code needs. */
export interface ParamSource {
  get(name: string): number;
}

/** The part of `Match` (PR #59) that the hazards code needs. */
export interface ClockSource {
  /** False in a pause, in the lobby, in the countdown and at the end. */
  readonly clockRunning: boolean;
}

/**
 * Seeded random numbers from M1-1, a number from 0 up to but not including 1.
 * Not used in this step: the random obstacle spawner (next step) needs it.
 */
export interface Rng {
  next(): number;
}

/** Name of the parameter for how long a fallen player waits, in seconds. */
export const PENALTY_PARAM = "game.penalty_s";

/** Name of the parameter for how long an obstacle of this type stays, in seconds. */
export function durationParam(type: ObstacleType): string {
  return `obstacles.${type}.duration_s`;
}

/** The request M1 gives to M3 when a penalty is over. */
export interface StandUpRequest {
  readonly player: number;
}

/** Whole ticks for a time in seconds. Never negative. */
export function secondsToTicks(seconds: number): number {
  return Math.max(0, Math.round(seconds * TICKS_PER_SECOND));
}

// ---- earthquake (M1-4) ----
// TAHMİN: the document says "motorcycles near the centre fall and the roads near the
// centre close" but gives no formula. The radius, the whole-board case and the
// vibrate command below are guesses and live here, in one place.

/** Side of the city, in metres (`contracts/city_plan.json`, `world.size_m`). */
export const CITY_SIZE_M = 500;

/** Zone number for "the whole board" in the admin command. */
export const WHOLE_BOARD = -1;

/** Radius of a whole-board earthquake: a little more than the corner distance (353.6 m). */
export const WHOLE_CITY_RADIUS_M = 360;

export const MAX_MAGNITUDE = 10;

/** Parameters of the earthquake (M1-5 `quake.*`). */
export const QUAKE_PARAMS = {
  strength: "quake.strength",
  minMagnitude: "quake.min_magnitude",
  radiusPerMag: "quake.radius_per_mag_m",
  duration: "quake.duration_s",
  roadClose: "quake.road_close_s",
  fallAt: "quake.fall_at",
  hitGap: "quake.hit_gap_s",
} as const;

/** Where an earthquake came from. The first two are `source` of a board event. */
export type QuakeSource = "hand" | "motors" | "admin";

/** An earthquake event of the board, as M2 gives it to M1 (`BoardEvent` of M1-1). */
export interface BoardQuakeEvent {
  source: "hand" | "motors";
  /** 0 to 10. */
  magnitude: number;
  /** 0 to 8. */
  zone: number;
  /** 0 to 1. Not used: M1 takes every event the board sends. */
  confidence: number;
}

/** The earthquake that is going on. Coordinates as in `contracts/` (x east, z south). */
export interface ActiveQuake {
  readonly source: QuakeSource;
  readonly magnitude: number;
  readonly zone: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly radius: number;
  /** In quake ticks (ticks of the running game clock), like `ObstacleList.ticks`. */
  readonly startTick: number;
  readonly endTick: number;
  /** Players that fell because of it. */
  readonly falls: readonly number[];
  /** Road segments that get something from this earthquake (a part of the roads inside the radius). */
  readonly roads: readonly number[];
  /** What comes after the shaking has started: what, where and when (quake ticks, like `startTick`). */
  readonly effects: readonly QuakeEffect[];
}

/** One thing the earthquake does to a road, some time after the shaking has started. */
export interface QuakeEffect {
  readonly type: ObstacleType;
  readonly segment: number;
  readonly lane: number;
  readonly pos: number;
  /** Quake tick in which it appears. */
  readonly tick: number;
  /** How long it stays after it appeared. */
  readonly durationTicks: number;
}

/** What the earthquake needs to know about a player (index in the array = player number). */
export interface QuakePlayer {
  x: number;
  z: number;
  fallen: boolean;
}

/** The part of the city plan the earthquake reads. */
export interface QuakeCityPlan {
  nodes: { id: number; x: number; z: number }[];
  segments: { id: number; a: number; b: number }[];
}

/** `V` of `contracts/board_protocol.md`. */
export interface VibrateCommand {
  mask: number;
  duty: number;
  ms: number;
  ramp_ms: number;
}

/** The part of the board link (M2-4 `BoardLink`) that the earthquake needs. */
export interface BoardPort {
  readonly connected: boolean;
  /** False when the board is not connected or refuses the command. */
  vibrate(cmd: VibrateCommand): boolean;
}

/** Bits of `mask`: bit 0 zone 0, bit 1 zone 2, bit 2 zone 6, bit 3 zone 8 (`board_protocol.md`). */
export const MOTOR_BIT_OF_ZONE: Readonly<Record<number, number>> = { 0: 1, 2: 2, 6: 4, 8: 8 };
export const ALL_MOTORS = 15;

// ---- what an earthquake does to the roads (TAHMİN) ----
// First the board shakes and nothing else happens. From QUAKE_FIRST_AT to QUAKE_LAST_AT of the
// length of the earthquake the damage shows up, one thing after the other. The shaking goes on
// to the end. Not every road is hit: the chance is QUAKE_HIT_BASE at a light earthquake and
// QUAKE_HIT_BASE + QUAKE_HIT_STRONG at the strongest one, and half of it at the edge of the area.
// An earthquake of a zone shakes the whole city too, but its damage stays around the zone: the
// chance goes down to QUAKE_FAR over QUAKE_NEAR_M. For the whole board it is spread over the city.
export const QUAKE_FIRST_AT = 0.25;
export const QUAKE_LAST_AT = 0.65;
export const QUAKE_HIT_BASE = 0.35;
export const QUAKE_HIT_STRONG = 0.45;
export const QUAKE_NEAR_M = 300;
export const QUAKE_FAR = 0.2;
/** A thing stays between these parts of `quake.road_close_s`, so they do not all end together. */
export const QUAKE_STAY_MIN = 0.5;
export const QUAKE_STAY_MAX = 1.5;
/**
 * What a hit road becomes, as cumulative chances in this order: road work (the road is closed),
 * heavy traffic (a jam), a puddle (a broken pipe), an accident.
 */
export const QUAKE_DAMAGE: readonly { type: ObstacleType; upTo: number }[] = [
  { type: "road_work", upTo: 0.3 },
  { type: "heavy_traffic", upTo: 0.55 },
  { type: "puddle", upTo: 0.85 },
  { type: "accident", upTo: 1 },
];

/** TAHMİN: soft start of the motors, in milliseconds. */
export const VIBRATE_RAMP_MS = 200;

/**
 * TAHMİN (K11, #22): after the board took the vibrate command of the admin button, M1 waits
 * this long for the board's event. When none comes, the earthquake starts in the game anyway.
 */
export const BOARD_WAIT_S = 1.5;

// ---- random obstacles and "obstacle ahead" (M1-4) ----
// TAHMİN: the document says only that a new obstacle never appears right next to a player or
// right in front of one, and that the admin can put one in front of a player.

/** A random obstacle is never closer than this (metres) to a player who is riding. */
export const SAFE_M = 40;

/** "Obstacle ahead": the obstacle goes this far (metres) in front of the player. */
export const AHEAD_M = 40;

/** "Obstacle ahead": places on the line ahead that are tried in this order (metres): `AHEAD_M` first, the place of the player itself last. */
export const AHEAD_TRIES_M: readonly number[] = [AHEAD_M, 25, 55, 15, 70, 8, 0];

/** "Obstacle ahead": the nearest road segment must be at most this far (metres) from that point. */
export const AHEAD_ROAD_MAX_M = 15;

/** A random obstacle looks for a free place at most this many times in one tick. */
export const SPAWN_TRIES = 10;

/** A random obstacle is placed between these parts of the segment, away from the crossings. */
export const SPAWN_POS_MIN = 0.15;
export const SPAWN_POS_MAX = 0.85;

/** Where a junction ends on a segment: half a road (7 m) of the 100 m. */
export const JUNCTION_POS = 0.07;

/** The whole junction at an end of the segment (contracts/README.md, Lanes): the whole road, exactly at 0 or 1. */
export function isJunction(o: { lane: number; pos: number }): boolean {
  return o.lane === 0 && (o.pos === 0 || o.pos === 1);
}

/** The junction at an end of a segment, by the ID rules of contracts/README.md. */
export function nodeAt(segment: number, pos: 0 | 1): number {
  const eastWest = segment < 30;
  const a = eastWest ? segment + Math.floor(segment / 5) : segment - 30;
  return pos === 0 ? a : a + (eastWest ? 1 : 6);
}

/** Name of the parameter for how often an obstacle of this type appears by itself, per minute. */
export function rateParam(type: ObstacleType): string {
  return `obstacles.${type}.rate_per_min`;
}

/** The part of the city plan that the hazards code reads (`contracts/city_plan.json`). */
export interface HazardPlan {
  grid?: { lane_width_m?: number };
  nodes: { id: number; x: number; z: number }[];
  segments: { id: number; a: number; b: number }[];
}
