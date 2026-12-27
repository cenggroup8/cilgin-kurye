// Delivery and scoring (M1-3, issue #31; module document 5.5 "Deliveries and points").
//
// A player gets a package automatically after stopping inside the area of the own
// team's store. It takes `PICKUP_S` until the package is in the box of the motorcycle;
// that long the motorcycle stands (M3 gets no throttle). Then a delivery point is chosen from the travel time table of M3: the
// points are sorted by time and cut in the middle into a near and a far half,
// and the admin's far chance of the player picks the half. Two players never
// get the same point at the same time. The points are base + bonus × expected
// time, fixed when the point is chosen. When the player stops inside the
// delivery area, the package is delivered automatically.
//
// Packages come in a queue for each team: the game starts with `game.queue_start`
// packages, a new one comes every `game.queue_every_s`, and the queue holds
// `game.queue_size`. A player takes a package only when one waits; a package that
// comes to a full queue is lost. The four teams get their packages at the same times.
//
// Time comes only from the tick number given by the game loop (M1-1), and
// random numbers only from the shared seeded generator. The loop gives the
// tick of the game clock, so a pause stops the "Find me" waiting time too.

import { candidatePositions, outsideCity } from "./candidates.js";
import type {
  DeliveryCityPlan,
  DeliveryEvent,
  ParamSource,
  PlayerDelivery,
  PlayerView,
  Point,
  RandomSource,
  TeamQueue,
  TravelTimeTable,
} from "./types.js";

/** Below this speed a player counts as stopped, m/s. */
export const STOP_SPEED_MPS = 0.5;
/** The motorcycle stands this long while the package comes into its box, s. */
export const PICKUP_S = 1.1;
/** The LED of the player flashes white for this long (v2.1, R5). */
export const FIND_ME_FLASH_S = 1;
/** Waiting time between two "Find me" presses. v2.1 asks for a waiting time but gives no length, so 5 s for now. */
export const FIND_ME_COOLDOWN_S = 5;

interface Rider {
  id: number;
  team: number;
  candidate: number | null;
  points: number;
  expectedTime_s: number;
  pickedAtTick: number;
  /** Until this tick the package is on its way into the box. */
  loadUntilTick: number;
  findMeUntilTick: number;
  findMeReadyAtTick: number;
  /** At the store, but the queue of the team is empty. */
  waits: boolean;
}

interface Queue {
  waiting: number;
  nextAtTick: number;
  delivered: number;
  missed: number;
  arrived: number;
}

export interface DeliveryDeps {
  plan: DeliveryCityPlan;
  params: ParamSource;
  rng: RandomSource;
  ticksPerSecond?: number;
  /** Length of a game on the game clock, ticks (for the package count of the whole game). Default 5 min. */
  gameTicks?: number;
}

export class Deliveries {
  private readonly plan: DeliveryCityPlan;
  private readonly params: ParamSource;
  private readonly rng: RandomSource;
  private readonly tps: number;
  private readonly positions: Map<number, Point>;
  /** Points outside the city: nobody gets them. */
  private readonly closed = new Set<number>();
  private readonly riders = new Map<number, Rider>();
  private readonly gameTicks: number;
  private teamScores = [0, 0, 0, 0];
  /** The queue of each team; empty until the first update of a game. */
  private queues: Queue[] = [];
  private queueStart = 0;
  /** The time between two packages that `nextAtTick` was made with. */
  private queueEvery = 0;

  constructor(deps: DeliveryDeps) {
    this.plan = deps.plan;
    this.params = deps.params;
    this.rng = deps.rng;
    this.tps = deps.ticksPerSecond ?? 30;
    this.gameTicks = deps.gameTicks ?? 300 * this.tps;
    this.positions = candidatePositions(deps.plan);
    for (const [id, at] of this.positions) if (outsideCity(deps.plan, at)) this.closed.add(id);
  }

  addPlayer(id: number, team: number): void {
    this.riders.set(id, {
      id,
      team,
      candidate: null,
      points: 0,
      expectedTime_s: 0,
      pickedAtTick: 0,
      loadUntilTick: 0,
      findMeUntilTick: 0,
      findMeReadyAtTick: 0,
      waits: false,
    });
  }

  /** The player leaves the game; its delivery point becomes free. */
  removePlayer(id: number): void {
    this.riders.delete(id);
  }

  /** New game: no packages, no points. Players stay. */
  reset(): void {
    this.teamScores = [0, 0, 0, 0];
    this.queues = [];
    for (const r of this.riders.values()) {
      r.candidate = null;
      r.points = 0;
      r.expectedTime_s = 0;
      r.pickedAtTick = 0;
      r.loadUntilTick = 0;
      r.findMeUntilTick = 0;
      r.findMeReadyAtTick = 0;
      r.waits = false;
    }
  }

  /** "Find me" was pressed in this tick. False while the player still has to wait. */
  findMe(tick: number, id: number): boolean {
    const r = this.riders.get(id);
    if (!r || tick < r.findMeReadyAtTick) return false;
    r.findMeUntilTick = tick + Math.round(FIND_ME_FLASH_S * this.tps);
    r.findMeReadyAtTick = tick + Math.round(FIND_ME_COOLDOWN_S * this.tps);
    return true;
  }

  /** Pickups and deliveries of one tick. `travel` gives the travel time table of a team. */
  update(tick: number, players: readonly PlayerView[], travel: (team: number) => TravelTimeTable): DeliveryEvent[] {
    const events: DeliveryEvent[] = [];
    this.fillQueues(tick);
    const ordered = [...players].sort((a, b) => a.id - b.id);
    for (const p of ordered) {
      const r = this.riders.get(p.id);
      if (!r) continue;
      r.waits = false;
      if (p.fallen) continue;

      if (r.candidate === null) {
        const store = this.plan.stores[r.team].pickup;
        if (Math.hypot(p.x - store.x, p.z - store.z) > store.radius_m) continue;
        const queue = this.queues[r.team];
        if (!queue || queue.waiting === 0) {
          r.waits = true; // the queue is empty; the player waits for the next package
          continue;
        }
        if (Math.abs(p.speed) >= STOP_SPEED_MPS) continue; // first the motorcycle stops
        const choice = this.choosePoint(r, travel(r.team));
        if (!choice) continue; // no free point now; the player waits at the store
        queue.waiting--;
        r.candidate = choice.candidate;
        r.points = choice.points;
        r.expectedTime_s = choice.time;
        r.pickedAtTick = tick;
        r.loadUntilTick = tick + Math.round(PICKUP_S * this.tps);
        events.push({ type: "picked_up", player: r.id, team: r.team, candidate: choice.candidate, points: choice.points, far: choice.far });
        continue;
      }

      const point = this.positions.get(r.candidate)!;
      const radius = this.params.get("game.delivery_radius_m");
      if (Math.hypot(p.x - point.x, p.z - point.z) <= radius && Math.abs(p.speed) < STOP_SPEED_MPS) {
        this.teamScores[r.team] += r.points;
        const queue = this.queues[r.team];
        if (queue) queue.delivered++;
        events.push({
          type: "delivered",
          player: r.id,
          team: r.team,
          candidate: r.candidate,
          points: r.points,
          time_s: (tick - r.pickedAtTick) / this.tps,
        });
        r.candidate = null;
        r.points = 0;
        r.expectedTime_s = 0;
      }
    }
    return events;
  }

  /** Delivery state of a player for the game state. */
  player(id: number, tick: number): PlayerDelivery {
    const r = this.riders.get(id);
    if (!r) throw new Error(`unknown player ${id}`);
    const store = this.plan.stores[r.team].pickup;
    const target = r.candidate === null ? { x: store.x, z: store.z } : this.positions.get(r.candidate)!;
    return {
      hasPackage: r.candidate !== null,
      candidate: r.candidate,
      points: r.points,
      expectedTime_s: r.expectedTime_s,
      compassTarget: { x: target.x, z: target.z },
      loadTicks: r.candidate === null ? 0 : Math.max(0, r.loadUntilTick - tick),
      packageWait_s: r.waits ? this.nextPackage_s(r.team, tick) : null,
      findMeWait_s: Math.max(0, (r.findMeReadyAtTick - tick) / this.tps),
      findMeActive: tick < r.findMeUntilTick,
    };
  }

  /** The package queues of the four teams. */
  teamQueues(tick: number): TeamQueue[] {
    const size = this.params.get("game.queue_size");
    const every = this.everyTicks();
    return [0, 1, 2, 3].map((team) => {
      const q = this.queues[team];
      if (!q) {
        const start = Math.min(size, this.params.get("game.queue_start"));
        return { team, waiting: start, size, nextIn_s: every / this.tps, delivered: 0, missed: 0, total: start + Math.floor(this.gameTicks / every) };
      }
      const left = q.nextAtTick <= this.gameTicks ? Math.floor((this.gameTicks - q.nextAtTick) / every) + 1 : 0;
      return {
        team,
        waiting: q.waiting,
        size,
        nextIn_s: Math.max(0, (q.nextAtTick - tick) / this.tps),
        delivered: q.delivered,
        missed: q.missed,
        total: this.queueStart + q.arrived + left,
      };
    });
  }

  /** Points of the four teams. */
  scores(): number[] {
    return [...this.teamScores];
  }

  /** Position of a delivery point. */
  position(candidate: number): Point {
    const p = this.positions.get(candidate);
    if (!p) throw new Error(`unknown delivery candidate ${candidate}`);
    return p;
  }

  /** Seconds until the next package of a team, 0 when none comes before the end of the game. */
  private nextPackage_s(team: number, tick: number): number {
    const next = this.queues[team]?.nextAtTick ?? Infinity;
    return next < this.gameTicks ? Math.max(0, (next - tick) / this.tps) : 0;
  }

  private everyTicks(): number {
    return Math.max(1, Math.round(this.params.get("game.queue_every_s") * this.tps));
  }

  /** Starts the queues at the first tick of a game, then brings a new package to every team on time. */
  private fillQueues(tick: number): void {
    const size = this.params.get("game.queue_size");
    const every = this.everyTicks();
    if (this.queues.length === 0) {
      this.queueStart = Math.min(size, this.params.get("game.queue_start"));
      this.queueEvery = every;
      this.queues = [0, 1, 2, 3].map(() => ({ waiting: this.queueStart, nextAtTick: tick + every, delivered: 0, missed: 0, arrived: 0 }));
    }
    // The admin changed the time: it counts from the last package, not only after the next one.
    if (this.queueEvery !== every) {
      for (const q of this.queues) q.nextAtTick = Math.max(tick, q.nextAtTick - this.queueEvery + every);
      this.queueEvery = every;
    }
    for (const q of this.queues) {
      // The admin made the queue smaller: the packages that do not fit any more are gone.
      if (q.waiting > size) q.waiting = size;
      while (tick >= q.nextAtTick) {
        if (q.waiting < size) q.waiting++;
        else q.missed++;
        q.arrived++;
        q.nextAtTick += every;
      }
    }
  }

  private choosePoint(r: Rider, table: TravelTimeTable): { candidate: number; points: number; time: number; far: boolean } | null {
    const taken = new Set<number>();
    for (const o of this.riders.values()) if (o.id !== r.id && o.candidate !== null) taken.add(o.candidate);

    const free: { id: number; time: number }[] = [];
    for (const [key, time] of Object.entries(table.times_s)) {
      const id = Number(key);
      if (time === null || !Number.isFinite(time) || taken.has(id) || this.closed.has(id) || !this.positions.has(id)) continue;
      free.push({ id, time });
    }
    if (free.length === 0) return null;
    free.sort((a, b) => a.time - b.time || a.id - b.id);

    // Cut in the middle: the near half gets the middle point when the count is odd.
    const cut = Math.ceil(free.length / 2);
    const near = free.slice(0, cut);
    const farHalf = free.slice(cut);
    const far = this.rng.next() < this.params.get(`players.${r.id}.far_chance`) && farHalf.length > 0;
    const pool = far ? farHalf : near;
    const pick = pool[Math.min(pool.length - 1, Math.floor(this.rng.next() * pool.length))];

    const base = this.params.get("game.delivery_base");
    const bonus = this.params.get("game.delivery_bonus");
    return { candidate: pick.id, points: Math.round(base + bonus * pick.time), time: pick.time, far };
  }
}
