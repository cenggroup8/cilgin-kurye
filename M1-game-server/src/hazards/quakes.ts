// The earthquake (M1-4, plan #23).
//
// One way in for all three sources: a hand hit and the motors of the board come as a
// board event (`onBoardEvent`), the admin button comes as `quake` (`HazardControl`).
// The admin button first sends the vibrate command to the board; the board then
// reports the shaking as an event, and that event starts the earthquake. When no board
// is connected (or it refuses the command) the button starts it directly; when the board
// took the command but no event comes in `BOARD_WAIT_S`, the button's earthquake starts
// anyway (K11).
// All of them end in `request`, so the same strength gives the same radius. There a weak one is
// raised to `quake.min_magnitude`: the board measures most hits by hand at 2 to 5, and with the
// radius of such a strength the board shook but no phone noticed it.
//
// An earthquake has a centre (the centre of the zone) and a radius (from the strength).
// At the start the board shakes and the motorcycles inside the radius shake with it. Near the
// end (`quake.fall_at` of the length, 0 = at once) every player inside the radius who has not
// fallen falls (one penalty each, through `Penalties`). The roads are not closed at once and not
// all of them: after a while (QUAKE_FIRST_AT to QUAKE_LAST_AT of the length) some of the
// roads whose middle is inside the radius get damage, one after the other: road work (the road
// is closed), heavy traffic, a puddle (a broken pipe) or an accident. Each of them stays for
// about `quake.road_close_s` from the moment it appears, so they go away one by one after the
// earthquake. The shaking goes on to the end. While one earthquake goes on, a second event is
// ignored, and for `quake.hit_gap_s` after its end the board starts no new one (the admin button
// still can). Time comes from `tick()`, which counts only while the game clock runs.
// No clock. The random choices come from a small generator that is seeded by the earthquake
// itself (the tick, the strength, the zone and the number of earthquakes), so they are the same
// when the same game is played again and the generator of the loop is not touched.

import {
  ALL_MOTORS,
  BOARD_WAIT_S,
  CITY_SIZE_M,
  MAX_MAGNITUDE,
  MOTOR_BIT_OF_ZONE,
  QUAKE_DAMAGE,
  QUAKE_FAR,
  QUAKE_FIRST_AT,
  QUAKE_HIT_BASE,
  QUAKE_HIT_STRONG,
  QUAKE_LAST_AT,
  QUAKE_NEAR_M,
  QUAKE_PARAMS,
  QUAKE_STAY_MAX,
  QUAKE_STAY_MIN,
  SPAWN_POS_MAX,
  SPAWN_POS_MIN,
  LANE_MAX,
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
  Obstacle,
  ObstacleType,
  ParamSource,
  QuakeCityPlan,
  QuakeEffect,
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
  /** `ObstacleList.closeRoad`, `ObstacleList.add` and the list itself. */
  obstacles: {
    closeRoad(segment: number, opts: { durationTicks?: number; source?: ObstacleSource }): AddResult;
    add(o: { type: ObstacleType; segment: number; lane: number; pos: number; source?: ObstacleSource; durationTicks?: number }): AddResult;
    readonly items: readonly Obstacle[];
  };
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
  /** When the last earthquake ended (a tick of `tickCount`), or null when there was none. */
  private endedAt: number | null = null;
  private dropped: number[] = [];
  /** When the players inside the area fall (a tick of `tickCount`), or null when that is done. */
  private fallAtTick: number | null = null;
  /** What the running earthquake still has to do, in the order of the ticks. */
  private pending: QuakeEffect[] = [];
  /** How many earthquakes there were since `clear`: part of the seed. */
  private count = 0;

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

  /** The strength that counts: at least `quake.min_magnitude`. */
  private raised(magnitude: number): number {
    return Math.min(MAX_MAGNITUDE, Math.max(magnitude, this.deps.params.get(QUAKE_PARAMS.minMagnitude)));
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
    // Hitting the table again and again must not make one earthquake after the other. The answer of
    // the motors to the admin button is not held back.
    const gap = secondsToTicks(this.deps.params.get(QUAKE_PARAMS.hitGap));
    if (!w && this.endedAt !== null && this.tickCount - this.endedAt < gap) return false;
    const ok = (w ? this.request(w.magnitude, w.zone, "motors", true) : this.request(e.magnitude, e.zone, e.source)).ok;
    // A hit by hand shakes the board too. The motors' own event comes back while this earthquake
    // goes on, so it is ignored. The admin button (`waiting`) has already started the motors.
    if (ok && e.source === "hand" && !this.waiting && this.deps.board.connected) {
      this.deps.board.vibrate(this.vibrateFor(e.magnitude, e.zone));
    }
    if (ok) this.waiting = null; // the board answered (or a hand was faster): no second earthquake
    return ok;
  }

  /**
   * The one way in. Ignored while an earthquake goes on. `fromButton`: the strength and zone
   * come from the admin button (also when the motors answer it), so the whole board is allowed.
   */
  request(asked: number, zone: number, source: QuakeSource, fromButton = source === "admin"): Result {
    // A board event never names the whole board; only the admin button does.
    const bad = check(asked, zone, fromButton ? WHOLE_BOARD : 0);
    if (bad) return bad;
    const magnitude = this.raised(asked);
    if (this.current) return { ok: false, error: "quake_active" };

    const { x, z } = zoneCenter(zone);
    const radius = this.radiusOf(magnitude, zone);
    const inside = (px: number, pz: number) => Math.hypot(px - x, pz - z) <= radius;

    const length = Math.max(1, secondsToTicks(this.deps.params.get(QUAKE_PARAMS.duration)));
    // The motorcycles shake first and fall near the end; 0 keeps the old rule (they fall at once).
    const fallAt = Math.min(1, Math.max(0, this.deps.params.get(QUAKE_PARAMS.fallAt)));
    const falls: number[] = [];
    if (fallAt === 0) {
      this.deps.players().forEach((p, player) => {
        if (!p.fallen && inside(p.x, p.z) && this.deps.penalties.onFall(player)) falls.push(player);
      });
      this.dropped.push(...falls);
      this.fallAtTick = null;
    } else {
      this.fallAtTick = this.tickCount + Math.max(1, Math.round(length * fallAt));
    }
    const effects = this.plan(magnitude, zone, x, z, radius, length);
    this.pending = [...effects];
    this.count++;
    const roads = effects.map((e) => e.segment);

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
      effects,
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
    this.appear();
    this.fallNow();
    const q = this.current;
    if (q !== null && q.endTick <= this.tickCount) {
      this.current = null;
      this.endedAt = this.tickCount;
      return q;
    }
    return null;
  }

  /** For a new game: no earthquake, time starts again. */
  clear(): void {
    this.current = null;
    this.waiting = null;
    this.tickCount = 0;
    this.endedAt = null;
    this.dropped = [];
    this.fallAtTick = null;
    this.pending = [];
    this.count = 0;
  }

  /** At `fallAtTick` the players who are inside the area then and still ride fall. */
  private fallNow(): void {
    const q = this.current;
    if (q === null || this.fallAtTick === null || this.tickCount < this.fallAtTick) return;
    this.fallAtTick = null;
    const falls: number[] = [];
    this.deps.players().forEach((p, player) => {
      if (!p.fallen && Math.hypot(p.x - q.centerX, p.z - q.centerZ) <= q.radius && this.deps.penalties.onFall(player)) falls.push(player);
    });
    this.dropped.push(...falls);
    this.current = Object.freeze({ ...q, falls });
  }

  /** Chooses what happens to which road and when. Only the earthquake itself seeds the choice. */
  private plan(magnitude: number, zone: number, x: number, z: number, radius: number, length: number): QuakeEffect[] {
    const rand = seeded(this.tickCount * 2654435761 + this.count * 40503 + zone * 977 + Math.round(magnitude * 1000));
    const effective = Math.min(MAX_MAGNITUDE, magnitude * this.deps.params.get(QUAKE_PARAMS.strength));
    const stay = secondsToTicks(this.deps.params.get(QUAKE_PARAMS.roadClose));
    const first = Math.max(1, Math.round(length * QUAKE_FIRST_AT));
    const last = Math.max(first, Math.round(length * QUAKE_LAST_AT));
    const effects: QuakeEffect[] = [];
    // One draw of each kind for every road inside the area, so the numbers stay in the same order.
    for (const m of this.middles) {
      const distance = Math.hypot(m.x - x, m.z - z);
      const hit = rand();
      const kind = rand();
      const laneDraw = rand();
      const posDraw = rand();
      const whenDraw = rand();
      const stayDraw = rand();
      if (distance > radius) continue;
      const inArea = radius > 0 ? 1 - 0.5 * (distance / radius) : 1;
      const near = zone === WHOLE_BOARD ? inArea : Math.min(inArea, Math.max(QUAKE_FAR, 1 - distance / QUAKE_NEAR_M));
      const chance = (QUAKE_HIT_BASE + QUAKE_HIT_STRONG * (effective / MAX_MAGNITUDE)) * near;
      if (!(hit < chance)) continue;
      const type = (QUAKE_DAMAGE.find((d) => kind < d.upTo) ?? QUAKE_DAMAGE[QUAKE_DAMAGE.length - 1]!).type;
      const whole = type === "road_work" || type === "heavy_traffic";
      effects.push({
        type,
        segment: m.id,
        lane: whole ? 0 : 1 + Math.min(LANE_MAX - 1, Math.floor(laneDraw * LANE_MAX)),
        pos: SPAWN_POS_MIN + (SPAWN_POS_MAX - SPAWN_POS_MIN) * posDraw,
        tick: this.tickCount + first + Math.floor((last - first) * whenDraw),
        durationTicks: Math.max(1, Math.round(stay * (QUAKE_STAY_MIN + (QUAKE_STAY_MAX - QUAKE_STAY_MIN) * stayDraw))),
      });
    }
    return effects.sort((a, b) => a.tick - b.tick || a.segment - b.segment);
  }

  /** The damage whose time has come appears now. A thing of the same kind in the same place is not doubled. */
  private appear(): void {
    while (this.pending.length > 0 && this.pending[0]!.tick <= this.tickCount) {
      const e = this.pending.shift()!;
      const { obstacles } = this.deps;
      if (e.type === "road_work") {
        obstacles.closeRoad(e.segment, { durationTicks: e.durationTicks, source: "quake" });
      } else if (!obstacles.items.some((o) => o.type === e.type && o.segment === e.segment && o.lane === e.lane)) {
        obstacles.add({ type: e.type, segment: e.segment, lane: e.lane, pos: e.pos, durationTicks: e.durationTicks, source: "quake" });
      }
    }
  }

  /**
   * TAHMİN: the board has 4 motors, under zones 0, 2, 6 and 8. A corner zone uses its own
   * motor, every other zone and the whole board use all four. The motors always run at
   * full power, however strong the earthquake is; the time is the time of the earthquake.
   */
  private vibrateFor(magnitude: number, zone: number): VibrateCommand {
    const effective = this.raised(magnitude) * this.deps.params.get(QUAKE_PARAMS.strength);
    return {
      mask: MOTOR_BIT_OF_ZONE[zone] ?? ALL_MOTORS,
      duty: effective > 0 ? 1 : 0,
      ms: Math.round(this.deps.params.get(QUAKE_PARAMS.duration) * 1000),
      ramp_ms: VIBRATE_RAMP_MS,
    };
  }
}

/** Small seeded generator (mulberry32): numbers from 0 up to but not including 1. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function check(magnitude: number, zone: number, min: number): Result | undefined {
  const goodMag = Number.isFinite(magnitude) && magnitude >= 0 && magnitude <= MAX_MAGNITUDE;
  const goodZone = Number.isInteger(zone) && zone >= min && zone <= 8;
  return goodMag && goodZone ? undefined : { ok: false, error: "bad_args" };
}
