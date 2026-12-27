// The delivery part of M1 (M1-3) in the game loop (I6, #161).
//
// `Deliveries` keeps its own players and works with plain numbers; this step is the bridge
// to the world of the loop:
//   - the players are the roster of the match (people and bots), with the team they play for;
//   - time is the game clock (`gameTimeTicks`), so a pause stops the "Find me" waiting time;
//   - the travel time table comes from M3 (`world.travelTimes`, [team][candidate index]);
//     until M3 sends one, a guess from the distance is used (see `guessTravel`);
//   - after the update the delivery state of each player and the team scores go into the world,
//     where the game state (M2 → phones and board) and the match (end of the game) read them.

import type { DeliveryStep, PostTickHook } from "../loop/tick.js";
import type { SeededRng } from "../loop/rng.js";
import type { WorldState } from "../state/world.js";
import { defaultDelivery, MATCH_DURATION_TICKS } from "../state/world.js";
import { Deliveries } from "./deliveries.js";
import type { DeliveryCityPlan, DeliveryEvent, ParamSource, TravelTimeTable } from "./types.js";

/** Guessed riding speed for the travel times before M3 sends its table, m/s. */
export const GUESS_SPEED_MPS = 8;

export interface DeliveryStepOptions {
  plan: DeliveryCityPlan;
  params: ParamSource;
  /** Who plays: the roster of the match (M1-2), people and bots. */
  roster: () => readonly { playerNo: number; team: number }[];
  ticksPerSecond?: number;
}

/** One finished delivery, for the admin's graphs (`delivery.time_s`, `delivery.distance_m`). */
export interface DeliveryDone {
  player: number;
  team: number;
  points: number;
  time_s: number;
  /** The way the motorcycle really rode between pickup and delivery, m. */
  distance_m: number;
}

export class RealDeliveryStep implements DeliveryStep, PostTickHook {
  readonly deliveries: Deliveries;
  /** What happened in the last tick (pickups, deliveries, "Find me"). */
  lastEvents: DeliveryEvent[] = [];
  /** Deliveries finished since `takeDone()` was called last. */
  private done: DeliveryDone[] = [];

  private readonly plan: DeliveryCityPlan;
  private readonly tps: number;
  private readonly roster: DeliveryStepOptions["roster"];
  private readonly seated = new Map<number, number>();
  private readonly odometer = new Map<number, number>();
  private readonly lastPos = new Map<number, { x: number; z: number }>();
  /** Random numbers of the loop. Set before every update; `Deliveries` reads them through this. */
  private rng: SeededRng | null = null;
  private lastGameTick = -1;
  private dirty = false;

  constructor(opts: DeliveryStepOptions) {
    this.plan = opts.plan;
    this.roster = opts.roster;
    this.tps = opts.ticksPerSecond ?? 30;
    this.deliveries = new Deliveries({
      gameTicks: MATCH_DURATION_TICKS,
      plan: opts.plan,
      params: opts.params,
      rng: {
        next: () => {
          if (!this.rng) throw new Error("delivery random numbers used outside the tick");
          return this.rng.nextFloat();
        },
      },
      ticksPerSecond: this.tps,
    });
  }

  update(world: WorldState, findMePlayers: Set<number>, rng: SeededRng): void {
    this.rng = rng;
    const tick = world.gameTimeTicks;
    // A new game: the clock went back. No packages, no points.
    if (tick < this.lastGameTick) this.restart(world);
    this.lastGameTick = tick;
    this.dirty = true;

    const roster = this.roster();
    this.seat(roster);

    const events: DeliveryEvent[] = [];
    for (const player of [...findMePlayers].sort((a, b) => a - b)) {
      if (this.seated.has(player) && this.deliveries.findMe(tick, player)) events.push({ type: "find_me", player });
    }

    const views = roster.map((r) => {
      const pose = world.poses[r.playerNo]!;
      return { id: r.playerNo, team: r.team, x: pose.x, z: pose.z, speed: pose.speed, fallen: pose.fallen };
    });
    this.ride(world, roster);
    const moved = this.deliveries.update(tick, views, (team) => this.travel(world, team));
    for (const e of moved) {
      if (e.type === "picked_up") this.odometer.set(e.player, 0);
      if (e.type === "delivered") {
        this.done.push({
          player: e.player,
          team: e.team,
          points: e.points,
          time_s: e.time_s,
          distance_m: this.odometer.get(e.player) ?? 0,
        });
        this.odometer.delete(e.player);
      }
    }
    events.push(...moved);
    this.lastEvents = events;
    this.write(world, tick);
  }

  /** Back in the lobby: clear the delivery state of the world (PostTickHook). */
  afterTick(world: Readonly<WorldState>): void {
    if (world.phase === "lobby" && this.dirty) this.restart(world as WorldState);
    if (world.phase !== "playing") this.lastEvents = [];
    // The packages of the start are in the depots before the game begins.
    if (world.phase === "countdown") {
      if (this.dirty) this.restart(world as WorldState);
      this.writeQueues(world as WorldState, 0);
    }
  }

  /** Finished deliveries since the last call. */
  takeDone(): DeliveryDone[] {
    const out = this.done;
    this.done = [];
    return out;
  }

  private restart(world: WorldState): void {
    this.deliveries.reset();
    for (const id of [...this.seated.keys()]) this.deliveries.removePlayer(id);
    this.seated.clear();
    this.odometer.clear();
    this.lastPos.clear();
    this.done = [];
    this.lastGameTick = -1;
    this.dirty = false;
    for (let i = 0; i < world.deliveries.length; i++) world.deliveries[i] = defaultDelivery();
    for (const s of world.scores) s.score = 0;
    world.queues = [];
  }

  /** The players of `Deliveries` follow the roster: new players come in, players that left go. */
  private seat(roster: readonly { playerNo: number; team: number }[]): void {
    const now = new Map(roster.map((r) => [r.playerNo, r.team]));
    for (const [id, team] of this.seated) {
      if (now.get(id) !== team) {
        this.deliveries.removePlayer(id);
        this.seated.delete(id);
      }
    }
    for (const [id, team] of now) {
      if (this.seated.has(id)) continue;
      this.deliveries.addPlayer(id, team);
      this.seated.set(id, team);
    }
  }

  /** Adds the way each player with a package rode in this tick. */
  private ride(world: WorldState, roster: readonly { playerNo: number }[]): void {
    for (const { playerNo } of roster) {
      const pose = world.poses[playerNo]!;
      const before = this.lastPos.get(playerNo);
      this.lastPos.set(playerNo, { x: pose.x, z: pose.z });
      const odo = this.odometer.get(playerNo);
      if (before && odo !== undefined) this.odometer.set(playerNo, odo + Math.hypot(pose.x - before.x, pose.z - before.z));
    }
  }

  private travel(world: WorldState, team: number): TravelTimeTable {
    const row = world.travelTimes[team];
    if (!row || row.length === 0) return this.guessTravel(team);
    const times_s: Record<string, number | null> = {};
    this.plan.delivery_candidates.forEach((c, i) => {
      const t = row[i];
      times_s[String(c.id)] = t === undefined || !Number.isFinite(t) ? null : t;
    });
    return { team, times_s };
  }

  /**
   * Until M3 sends travel times (I3): the road distance on the grid (x and z added) from the
   * store of the team, at `GUESS_SPEED_MPS`. Near and far points are then still near and far.
   */
  private guessTravel(team: number): TravelTimeTable {
    const store = this.plan.stores[team]!.pickup;
    const times_s: Record<string, number | null> = {};
    for (const c of this.plan.delivery_candidates) {
      const p = this.deliveries.position(c.id);
      times_s[String(c.id)] = (Math.abs(p.x - store.x) + Math.abs(p.z - store.z)) / GUESS_SPEED_MPS;
    }
    return { team, times_s };
  }

  private write(world: WorldState, tick: number): void {
    const tps = this.tps;
    for (let i = 0; i < world.deliveries.length; i++) {
      if (!this.seated.has(i)) {
        world.deliveries[i] = defaultDelivery();
        continue;
      }
      const d = this.deliveries.player(i, tick);
      world.deliveries[i] = {
        hasPackage: d.hasPackage,
        targetPoint: d.candidate ?? -1,
        targetPoints: d.points,
        compassTarget: { x: d.compassTarget.x, z: d.compassTarget.z },
        loadTicks: d.loadTicks,
        packageWait: d.packageWait_s === null ? -1 : Math.ceil(d.packageWait_s),
        findMeCooldown: Math.ceil(d.findMeWait_s * tps),
        findMeFlash: d.findMeActive,
      };
    }
    const scores = this.deliveries.scores();
    for (const s of world.scores) s.score = scores[s.team] ?? 0;
    this.writeQueues(world, tick);
  }

  private writeQueues(world: WorldState, tick: number): void {
    world.queues = this.deliveries.teamQueues(tick).map((q) => ({
      team: q.team,
      waiting: q.waiting,
      size: q.size,
      nextInSeconds: Math.ceil(q.nextIn_s),
      delivered: q.delivered,
      missed: q.missed,
      total: q.total,
    }));
  }
}

