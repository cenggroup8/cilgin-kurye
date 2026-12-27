// The one obstacle list of the game (M1-4, plan #23).
//
// M3, M4, M5 and M6 all read this list. Every change makes `version` one higher,
// so a reader sees that the list changed with one number. No clock and no random
// numbers: time comes from `tick()`, which counts only while the game clock runs,
// so a pause stops every end time. The outside face (`addObstacle`,
// `removeObstacle`, `closeRoad`) fits `HazardControl` of PR #61; `obstacleAhead`
// comes in the next step, `quake` is in `quakes.ts`.

import {
  durationParam,
  isJunction,
  LANE_MAX,
  OBSTACLE_TYPES,
  MAX_OBSTACLE_LENGTH_M,
  MAX_OBSTACLES,
  nodeAt,
  SEGMENT_COUNT,
  SEGMENT_LENGTH_M,
  USUAL_LENGTH_M,
  secondsToTicks,
} from "./estimates.js";
import type {
  AddResult,
  ClockSource,
  Obstacle,
  ObstacleSource,
  ObstacleType,
  ParamSource,
  Result,
} from "./estimates.js";

export interface ObstacleListDeps {
  params: ParamSource;
  clock: ClockSource;
}

/** What the random spawner and the earthquake give to `add`. */
export interface NewObstacle {
  type: ObstacleType;
  segment: number;
  lane: number;
  pos: number;
  /** Length along the road in metres (drawn by the admin). Without it the usual size of the type. */
  length?: number;
  source?: ObstacleSource;
  /** How long it stays, in ticks. Without it, the parameter of its type is used. */
  durationTicks?: number;
}

type Stretch = Pick<Obstacle, "type" | "lane" | "pos" | "length">;
type Place = Pick<Obstacle, "segment" | "lane" | "pos">;

function validSegment(segment: number): boolean {
  return Number.isInteger(segment) && segment >= 0 && segment < SEGMENT_COUNT;
}

/** Both on the same junction, or on the same road in lanes that meet (lane 0 is the whole road). */
function samePlace(a: Place, b: Place): boolean {
  if (isJunction(a) !== isJunction(b)) return false;
  if (isJunction(a)) return nodeAt(a.segment, a.pos as 0 | 1) === nodeAt(b.segment, b.pos as 0 | 1);
  return a.segment === b.segment && (a.lane === b.lane || a.lane === 0 || b.lane === 0);
}

/** What an obstacle covers along its road, metres. The ends of a road belong to the junctions: they do not count. */
function spanOf(o: Stretch): { from: number; to: number } {
  const half = (o.length || USUAL_LENGTH_M[o.type]) / 2;
  const edge = (SEGMENT_LENGTH_M - MAX_OBSTACLE_LENGTH_M) / 2;
  const onRoad = (m: number) => Math.min(SEGMENT_LENGTH_M - edge, Math.max(edge, m));
  return { from: onRoad(o.pos * SEGMENT_LENGTH_M - half), to: onRoad(o.pos * SEGMENT_LENGTH_M + half) };
}

/**
 * The one place of a new obstacle and the ones it meets, or null when there is nothing to join: it adds
 * nothing to what is there, it does not touch it, or it is a click and not a stretch (a click that lands a
 * little beside the last one must not make the obstacle grow). In different lanes it is the whole road.
 */
function joined(o: Stretch, same: readonly Obstacle[]): Pick<Obstacle, "lane" | "pos" | "length"> | null {
  const wider = o.lane === 0 && same.every((x) => x.lane !== 0);
  if (isJunction(o) || (!o.length && !wider)) return null;
  const mine = spanOf(o);
  const spans = same.map(spanOf);
  if (!spans.every((s) => s.from <= mine.to && s.to >= mine.from)) return null;
  // `pos` and `length` are rounded, so a stretch that is drawn again can differ by some centimetres.
  const slack = 0.2;
  const inside = (s: { from: number; to: number }) => mine.from >= s.from - slack && mine.to <= s.to + slack;
  if (!wider && spans.some(inside)) return null;
  const from = Math.min(mine.from, ...spans.map((s) => s.from));
  const to = Math.max(mine.to, ...spans.map((s) => s.to));
  const lane = same.every((x) => x.lane === o.lane) ? o.lane : 0;
  // Without a drawn length on any side it keeps the usual size of its type.
  if (!o.length && same.every((x) => x.length === undefined)) return { lane, pos: o.pos };
  return { lane, pos: Math.round((from + to) * 5) / 1000, length: to - from };
}

export class ObstacleList {
  private readonly deps: ObstacleListDeps;
  private list: Obstacle[] = [];
  private nextId = 0;
  private versionNumber = 0;
  private tickCount = 0;

  constructor(deps: ObstacleListDeps) {
    this.deps = deps;
  }

  /** Goes up by one on every change of the list. Never goes down. */
  get version(): number {
    return this.versionNumber;
  }

  /** Ticks of the running game clock since the start (or the last `clear`). */
  get ticks(): number {
    return this.tickCount;
  }

  /** The obstacles now, oldest first. The entries cannot be changed. */
  get items(): readonly Obstacle[] {
    return this.list.slice();
  }

  /** Ticks left of an obstacle, or undefined when it is not in the list. */
  ticksLeft(id: number): number | undefined {
    const o = this.list.find((x) => x.id === id);
    return o === undefined ? undefined : o.endTick - this.tickCount;
  }

  // ---- the face that PR #61 (`HazardControl`) calls ----

  addObstacle(o: { type: ObstacleType; segment: number; lane: number; pos: number; length?: number }): AddResult {
    return this.add({
      type: o.type, segment: o.segment, lane: o.lane, pos: o.pos, source: "admin",
      ...(o.length === undefined ? {} : { length: o.length }),
    });
  }

  removeObstacle(id: number): Result {
    const index = this.list.findIndex((x) => x.id === id);
    if (index < 0) return { ok: false, error: "unknown_obstacle" };
    this.list.splice(index, 1);
    this.versionNumber++;
    return { ok: true };
  }

  /**
   * Road work on a whole segment. A road that is closed already stays as it is (`already_there`).
   * The earthquake gives its own end time and `source`; without them the
   * duration parameter of road work and `admin` are used, as before.
   */
  closeRoad(segment: number, opts: { durationTicks?: number; source?: ObstacleSource } = {}): AddResult {
    return this.add({ type: "road_work", segment, lane: 0, pos: 0.5, ...opts });
  }

  // ---- for the random spawner and the earthquake (next steps) ----

  /**
   * The one way into the list. A lane, a road and a junction hold one obstacle of a type. A stretch the
   * admin draws over one that is there becomes one obstacle with it, that reaches over both and stays as
   * long as the later one. Every other second one is refused, however often the admin clicks; what is there
   * then stays at least as long as the refused one would have.
   */
  add(o: NewObstacle): AddResult {
    if (!(OBSTACLE_TYPES as readonly unknown[]).includes(o.type)) return { ok: false, error: "bad_type" };
    if (!validSegment(o.segment)) return { ok: false, error: "unknown_road" };
    if (!Number.isInteger(o.lane) || o.lane < 0 || o.lane > LANE_MAX) return { ok: false, error: "unknown_lane" };
    if (!Number.isFinite(o.pos) || o.pos < 0 || o.pos > 1) return { ok: false, error: "bad_pos" };
    if (o.durationTicks !== undefined && !(Number.isFinite(o.durationTicks) && o.durationTicks > 0)) {
      return { ok: false, error: "bad_duration" };
    }
    if (o.length !== undefined && !(Number.isFinite(o.length) && o.length >= 0 && o.length <= MAX_OBSTACLE_LENGTH_M)) {
      return { ok: false, error: "bad_length" };
    }

    const duration =
      o.durationTicks !== undefined
        ? Math.round(o.durationTicks)
        : secondsToTicks(this.deps.params.get(durationParam(o.type)));
    const source = o.source ?? "admin";
    const same = this.list.filter((x) => x.type === o.type && samePlace(x, o));
    const endTick = Math.max(this.tickCount + Math.max(1, duration), ...same.map((x) => x.endTick));
    const place = same.length === 0 ? o : source === "admin" ? joined(o, same) : null;
    if (place === null) {
      if (same.some((x) => x.endTick < endTick)) {
        this.list = this.list.map((x) => (same.includes(x) ? Object.freeze({ ...x, endTick }) : x));
        this.versionNumber++;
      }
      return { ok: false, error: "already_there" };
    }
    if (this.list.length - same.length >= MAX_OBSTACLES) return { ok: false, error: "too_many_obstacles" };

    const item: Obstacle = Object.freeze({
      id: this.nextId++,
      type: o.type,
      segment: o.segment,
      lane: place.lane,
      pos: place.pos,
      // A length of 0 is the same as none: the usual size. A junction has one size.
      ...(place.length !== undefined && place.length > 0 && !isJunction(place) ? { length: Math.round(place.length * 10) / 10 } : {}),
      source,
      endTick,
    });
    this.list = [...this.list.filter((x) => !same.includes(x)), item];
    this.versionNumber++;
    return { ok: true, id: item.id };
  }

  /**
   * Step 6 of the tick. While the game clock does not run (pause, countdown,
   * lobby, end) nothing happens: no time passes and nothing ends. Returns the
   * obstacles that ended in this tick; the version goes up once for all of them.
   */
  tick(): Obstacle[] {
    if (!this.deps.clock.clockRunning) return [];
    this.tickCount++;
    const ended = this.list.filter((x) => x.endTick <= this.tickCount);
    if (ended.length > 0) {
      this.list = this.list.filter((x) => x.endTick > this.tickCount);
      this.versionNumber++;
    }
    return ended;
  }

  /**
   * For a new game (reset to the lobby): empty list, ids and time start again.
   * The version only goes up, so a reader never sees it go back.
   */
  clear(): void {
    if (this.list.length > 0) this.versionNumber++;
    this.list = [];
    this.nextId = 0;
    this.tickCount = 0;
  }
}
