// The earthquake (M1-4, plan #23).
//
// One way in for all three sources: a hand hit and the motors of the board come as a
// board event (`onBoardEvent`), the admin button comes as `quake` (`HazardControl`).
// The admin button first sends the vibrate command to the board; the board then
// reports the shaking as an event, and that event starts the earthquake. When no board
// is connected (or it refuses the command) the button starts it directly; when the board
// took the command but no event comes in `BOARD_WAIT_S`, the button's earthquake starts
// anyway (K11).
// All of them end in `request`, so the same strength gives the same radius.
//
// An earthquake has a centre (the centre of the zone) and a radius (from the strength).
// At the start, every player inside the radius who has not fallen falls (one penalty
// each, through `Penalties`) and every road segment whose middle is inside the radius
// gets road work for `quake.road_close_s`. While one earthquake goes on, a second event
// is ignored. Time comes from `tick()`, which counts only while the game clock runs.
// No clock and no random numbers.

import {
  ALL_MOTORS,
  BOARD_WAIT_S,
  CITY_SIZE_M,
  MAX_MAGNITUDE,
  MOTOR_BIT_OF_ZONE,
  QUAKE_PARAMS,
  VIBRATE_RAMP_MS,
  WHOLE_BOARD,
  WHOLE_CITY_RADIUS_M,
  secondsToTicks,
} from "./estimates.js";
import type {
  ActiveQuake,
  AddResult,
  BoardPort,
  BoardQuakeEvent,
  ClockSource,
  ObstacleSource,
  ParamSource,
  QuakeCityPlan,
  QuakePlayer,
  QuakeSource,
  Result,
  VibrateCommand,
} from "./estimates.js";

export interface QuakesDeps {
  params: ParamSource;
  clock: ClockSource;
  plan: QuakeCityPlan;
  board: BoardPort;
  /** Poses of the players now, index = player number. */
  players: () => readonly QuakePlayer[];
  /** `ObstacleList.closeRoad`. */
  obstacles: { closeRoad(segment: number, opts: { durationTicks?: number; source?: ObstacleSource }): AddResult };
  /** `Penalties.onFall`: false when nothing started (already waiting). */
  penalties: { onFall(player: number): boolean };
}

/** Centre of a zone in metres (`contracts/README.md`, Zones). −1 is the middle of the board. */
export function zoneCenter(zone: number): { x: number; z: number } {
  if (zone === WHOLE_BOARD) return { x: CITY_SIZE_M / 2, z: CITY_SIZE_M / 2 };
  const row = Math.floor(zone / 3);
  const column = zone % 3;
  return { x: ((column + 0.5) * CITY_SIZE_M) / 3, z: ((row + 0.5) * CITY_SIZE_M) / 3 };
}

export class Quakes {
  private readonly deps: QuakesDeps;
  private readonly middles: { id: number; x: number; z: number }[];
  private current: ActiveQuake | null = null;
  /** The admin button's earthquake while the board is asked to shake (K11). */
  private waiting: { magnitude: number; zone: number; untilTick: number } | null = null;
  private tickCount = 0;
  private dropped: number[] = [];

  constructor(deps: QuakesDeps) {
    this.deps = deps;
    const nodes = new Map(deps.plan.nodes.map((n) => [n.id, n]));
    this.middles = [];
    for (const s of deps.plan.segments) {
      const a = nodes.get(s.a);
      const b = nodes.get(s.b);
      if (a && b) this.middles.push({ id: s.id, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
    }
  }

  /** The earthquake that is going on, or null. */
  get active(): ActiveQuake | null {
    return this.current;
  }

  /** Ticks of the running game clock since the start (or the last `clear`). */
  get ticks(): number {
    return this.tickCount;
  }

  /** Radius in metres for a strength and a zone. The same for every source. */
  radiusOf(magnitude: number, zone: number): number {
    if (zone === WHOLE_BOARD) return WHOLE_CITY_RADIUS_M;
    const effective = Math.min(MAX_MAGNITUDE, magnitude * this.deps.params.get(QUAKE_PARAMS.strength));
    return this.deps.params.get(QUAKE_PARAMS.radiusPerMag) * effective;
  }

  // ---- the face that PR #61 (`HazardControl.quake`) calls ----

  /** The admin button. Starts the motors of the board; the board's event starts the earthquake. */
  quake(magnitude: number, zone: number): Result {
    const bad = check(magnitude, zone, WHOLE_BOARD);
    if (bad) return bad;
    if (this.current || this.waiting) return { ok: false, error: "quake_active" };
    const { board } = this.deps;
    if (board.connected && board.vibrate(this.vibrateFor(magnitude, zone))) {
      this.waiting = { magnitude, zone, untilTick: this.tickCount + secondsToTicks(BOARD_WAIT_S) };
      return { ok: true };
    }
    return this.request(magnitude, zone, "admin");
  }

  /** Step 2 of the tick: an event of the board. False when it was ignored. */
  onBoardEvent(e: BoardQuakeEvent): boolean {
    if (e.source !== "hand" && e.source !== "motors") return false;
    // The motors answer the admin button: its strength and zone count (the board cannot name
    // the whole board, and it measures the shaking only roughly).
    const w = e.source === "motors" ? this.waiting : null;
    const ok = (w ? this.request(w.magnitude, w.zone, "motors", true) : this.request(e.magnitude, e.zone, e.source)).ok;
    if (ok) this.waiting = null; // the board answered (or a hand was faster): no second earthquake
    return ok;
  }

  /**
   * The one way in. Ignored while an earthquake goes on. `fromButton`: the strength and zone
   * come from the admin button (also when the motors answer it), so the whole board is allowed.
   */
  request(magnitude: number, zone: number, source: QuakeSource, fromButton = source === "admin"): Result {
    // A board event never names the whole board; only the admin button does.
    const bad = check(magnitude, zone, fromButton ? WHOLE_BOARD : 0);
    if (bad) return bad;
    if (this.current) return { ok: false, error: "quake_active" };

    const { x, z } = zoneCenter(zone);
    const radius = this.radiusOf(magnitude, zone);
    const inside = (px: number, pz: number) => Math.hypot(px - x, pz - z) <= radius;

    const falls: number[] = [];
    this.deps.players().forEach((p, player) => {
      if (!p.fallen && inside(p.x, p.z) && this.deps.penalties.onFall(player)) falls.push(player);
    });
    this.dropped.push(...falls);

    const roads: number[] = [];
    const durationTicks = secondsToTicks(this.deps.params.get(QUAKE_PARAMS.roadClose));
    for (const m of this.middles) {
      if (!inside(m.x, m.z)) continue;
      roads.push(m.id);
      this.deps.obstacles.closeRoad(m.id, { durationTicks, source: "quake" });
    }

    const length = Math.max(1, secondsToTicks(this.deps.params.get(QUAKE_PARAMS.duration)));
    this.current = Object.freeze({
      source,
      magnitude,
      zone,
      centerX: x,
      centerZ: z,
      radius,
      startTick: this.tickCount,
      endTick: this.tickCount + length,
      falls,
      roads,
    });
    return { ok: true };
  }

  /** The players that fell since the last call. The loop gives them to M3 as `falls`. */
  takeFalls(): number[] {
    const out = this.dropped;
    this.dropped = [];
    return out;
  }

  /**
   * Step 6 of the tick. While the game clock does not run nothing happens. Returns the
   * earthquake that ended in this tick, or null.
   */
  tick(): ActiveQuake | null {
    if (!this.deps.clock.clockRunning) return null;
    this.tickCount++;
    const w = this.waiting;
    if (w !== null && w.untilTick <= this.tickCount) {
      // K11: the board took the command but sent no event. Start it in the game.
      this.waiting = null;
      this.request(w.magnitude, w.zone, "admin");
    }
    const q = this.current;
    if (q !== null && q.endTick <= this.tickCount) {
      this.current = null;
      return q;
    }
    return null;
  }

  /** For a new game: no earthquake, time starts again. */
  clear(): void {
    this.current = null;
    this.waiting = null;
    this.tickCount = 0;
    this.dropped = [];
  }

  /**
   * TAHMİN: the board has 4 motors, under zones 0, 2, 6 and 8. A corner zone uses its own
   * motor, every other zone and the whole board use all four. The strength is the
   * strength of the earthquake from 0 to 1, the time is the time of the earthquake.
   */
  private vibrateFor(magnitude: number, zone: number): VibrateCommand {
    const effective = Math.min(MAX_MAGNITUDE, magnitude * this.deps.params.get(QUAKE_PARAMS.strength));
    return {
      mask: MOTOR_BIT_OF_ZONE[zone] ?? ALL_MOTORS,
      duty: effective / MAX_MAGNITUDE,
      ms: Math.round(this.deps.params.get(QUAKE_PARAMS.duration) * 1000),
      ramp_ms: VIBRATE_RAMP_MS,
    };
  }
}

function check(magnitude: number, zone: number, min: number): Result | undefined {
  const goodMag = Number.isFinite(magnitude) && magnitude >= 0 && magnitude <= MAX_MAGNITUDE;
  const goodZone = Number.isInteger(zone) && zone >= min && zone <= 8;
  return goodMag && goodZone ? undefined : { ok: false, error: "bad_args" };
}
