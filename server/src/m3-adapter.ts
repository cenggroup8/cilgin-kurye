// The real M3 behind M1's `M3Proxy` (I3, #158).
//
// M1 calls `traffic()` and then `physics()` once in every tick of the running game (M1 module
// document 5.1, M3 module document 7.5). This file is the border between the two modules: it
// turns the M1 world (contracts coordinates: x east, z south, heading in degrees clockwise from
// north) into the input of the M3 parts and their output back into the M1 world.
//
//   traffic(): NPC cars (M3-4), road speeds and new routes (M3-3), bot controls (M3-5),
//              travel times from every store to every delivery point (M3-3)
//   physics(): motorcycles (M3-1, M3-2): poses, collisions, falls
//
// The modules are separate packages, so the M3 code is imported by path like M1 and M2.
// Everything M3 needs to remember between ticks (bikes, cars, bots, car hits) is kept here.

import type { M3Proxy } from "../../M1-game-server/src/loop/tick.js";
import type {
  CollisionEvent as M1Collision,
  ControlInput,
  FallEvent as M1Fall,
  NpcCar,
  ObstacleEntry,
  PhysicsOutput as M1PhysicsOutput,
  PhysicsRequest,
  Pose,
  TrafficOutput as M1TrafficOutput,
  TrafficRequest,
} from "../../M1-game-server/src/loop/types.js";
import { defaultPose, MAX_PLAYERS, type WorldState } from "../../M1-game-server/src/state/world.js";
import { fromContractPoint, toContractHeading, toContractPoint } from "../../M3-physics-traffic/src/common/coords.js";
import type { Obstacle } from "../../M3-physics-traffic/src/common/types.js";
import {
  addBike,
  applyParamChanges,
  CITY_STAGES,
  cityWorld,
  PHYSICS_PARAM_KEYS,
  removeBike,
  stepPhysics,
  worldObstacles,
  worldQuake,
  type BikeState,
  type HitKind,
  type PhysicsWorld,
  type WorldPlan,
} from "../../M3-physics-traffic/src/physics/index.js";
import { BotFleet, skillFromLevel, type BotCityPlan, type BotNeighbour } from "../../M3-physics-traffic/src/traffic/bots/index.js";
import {
  NpcTraffic,
  roadSpeeds,
  toContractCar,
  TRAFFIC_PARAM_KEYS,
  trafficParamChanges,
  type CarHit,
  type NpcCarPose,
} from "../../M3-physics-traffic/src/traffic/npc/index.js";

export type M3Plan = WorldPlan & BotCityPlan & { stores: readonly { team: number; node: number; pickup: { x: number; z: number; radius_m: number } }[] };

export interface M3AdapterOptions {
  plan: M3Plan;
  /** Who plays: the roster of the match (people and bots), with the team and who drives. */
  roster: () => readonly { playerNo: number; team: number; botControlled: boolean }[];
  /** The world of M1, for what the M3 calls do not carry: game clock, controls, deliveries. */
  world: () => WorldState;
  /** The parameter registry of M1-5. The M3 parameters are read from it every tick. */
  params: { get(name: string): number };
  seed: number;
  dt?: number;
}

/** Routes and travel times are made again at most this often while the obstacles stay, ticks (1 s). */
const ROUTE_EVERY_TICKS = 30;
/** Cars and motorcycles closer than this are given to a bot as neighbours, m. */
const CAR_NEAR_M = 30;
const BIKE_NEAR_M = 20;

/** The parameters of M3 in the registry of M1 (M1 param-list.ts, owner "M3"). */
const M3_PARAMS = [
  ...Object.values(PHYSICS_PARAM_KEYS),
  ...Object.values(TRAFFIC_PARAM_KEYS),
  "physics.bot_skill",
];

/** Slower than this a motorcycle stands, m/s. */
const ROLLS_MPS = 0.05;

const FALL_CAUSE: Record<HitKind, M1Fall["cause"]> = {
  building: "collision",
  wall: "collision",
  barrier: "collision",
  npc: "collision",
  bike: "collision",
  obstacle: "obstacle",
};
const HIT_WITH: Record<HitKind, M1Collision["withWhat"]> = {
  building: "building",
  wall: "wall",
  barrier: "barrier",
  obstacle: "barrier",
  npc: "npc",
  bike: "bike",
};

/**
 * The control of a motorcycle that gets its package: it stands, whatever the rider presses. The brake
 * only while it still rolls, because a held brake starts the reverse. The phone does the same.
 */
function standStill(sent: { seq: number }, speed: number) {
  return { seq: sent.seq, throttle: 0, brake: speed > ROLLS_MPS ? 1 : 0, steer: 0 };
}

export class M3Adapter implements M3Proxy {
  private readonly opts: M3AdapterOptions;
  private readonly dt: number;
  private physicsWorld!: PhysicsWorld;
  private npc!: NpcTraffic;
  private fleet!: BotFleet;
  private cars: NpcCarPose[] = [];
  private carHits: CarHit[] = [];
  private obstacles: Obstacle[] = [];
  private obstacleKey = "";
  private routesAge = Infinity;
  private travel: number[][] = [];
  private paramValues = new Map<string, number>();
  /** Control number of the slot when a bot took it, so a person who comes back is heard again. */
  private seqBeforeBot = new Map<number, number>();
  private lastGameTick = -1;
  private tickNo = 0;

  constructor(opts: M3AdapterOptions) {
    this.opts = opts;
    this.dt = opts.dt ?? 1 / 30;
    this.build();
  }

  /** The physics world, for tests and the phone's predictor checks. */
  get physicsState(): Readonly<PhysicsWorld> {
    return this.physicsWorld;
  }

  /** The countdown of a new game: a fresh city with the motorcycles of this game at their stores. */
  newGame(): Pose[] {
    this.build();
    this.seat(this.opts.world());
    return this.poses(this.bikes());
  }

  traffic(req: TrafficRequest): M1TrafficOutput {
    const world = this.opts.world();
    // A new game: the game clock went back. All cars, bikes and bots go.
    if (world.gameTimeTicks < this.lastGameTick) this.build();
    this.lastGameTick = world.gameTimeTicks;
    this.tickNo = req.tick;

    const trafficParams = this.readParams();
    this.seat(world);
    this.setObstacles(req.obstacles);

    const bikes = this.bikes();
    const out = this.npc.step({
      dt: this.dt,
      players: bikes.map((b) => ({ id: b.id, x: b.x, y: b.y, heading: b.heading, speed: b.speed, fallen: b.fallen })),
      obstacles: this.obstacles,
      carHits: this.carHits,
      ...(trafficParams ? { params: trafficParams } : {}),
    });
    this.cars = out.cars;
    this.routes();

    const botControls: ControlInput[] = [];
    for (const [player, bot] of this.fleet.bots) {
      const bike = this.physicsWorld.bikes.get(player);
      if (!bike) continue;
      const d = world.deliveries[player]!;
      const c = bot.tick({
        pose: bike,
        carrying: d.hasPackage,
        delivery: d.targetPoint >= 0 ? d.targetPoint : null,
        neighbours: this.neighbours(player, bikes),
      }, this.dt);
      // M1 takes a control only with a higher number than the one it has.
      const seq = world.controls[player]!.seq + 1;
      botControls.push({ player, seq, throttle: c.throttle, brake: c.brake, steer: c.steer });
    }

    return {
      npcCars: this.cars.map((c) => this.toM1Car(c)),
      botControls,
      travelTimes: this.travel,
      trafficMetrics: {
        npcCount: out.metrics.carCount,
        meanNpcSpeed: out.metrics.meanSpeed,
        botRouteChanges: this.fleet.routeChanges(),
      },
    };
  }

  physics(req: PhysicsRequest): M1PhysicsOutput {
    const quake = req.quake?.active ? worldQuake(req.quake) : null;
    const bikes = this.bikes();
    const { deliveries } = this.opts.world();
    const out = stepPhysics(
      this.physicsWorld,
      {
        tick: this.tickNo,
        dt: this.dt,
        bikes: bikes.map((b) => {
          const sent = req.controls[b.id]!;
          const c = deliveries[b.id]!.loadTicks > 0 ? standStill(sent, b.speed) : sent;
          return {
            player: b.id,
            speedFactor: this.param(`players.${b.id}.speed_factor`, 1),
            control: { throttle: c.throttle, brake: c.brake, steer: c.steer, seq: c.seq },
          };
        }),
        obstacles: this.obstacles,
        npcCars: this.cars,
        quake,
        fall: req.falls.filter((p) => this.physicsWorld.bikes.has(p)),
        standUp: req.standUp.filter((p) => this.physicsWorld.bikes.has(p)),
      },
      CITY_STAGES,
    );
    // Car hits go to the traffic part in the next tick (M3 module document 7.5).
    this.carHits = out.carHits;

    const poses = this.poses(out.bikes);
    const collisions: M1Collision[] = [];
    const falls: M1Fall[] = [];
    for (const e of out.events) {
      if (e.kind === "collision") {
        collisions.push({
          player: e.player,
          withWhat: HIT_WITH[e.with],
          ...(e.with === "bike" && e.other !== null ? { otherPlayer: e.other } : {}),
          impactSpeed: e.impactSpeed,
        });
      } else {
        falls.push({ player: e.player, cause: FALL_CAUSE[e.cause], impactSpeed: e.impactSpeed });
      }
    }
    return { poses, collisions, falls };
  }

  /** Everything new: the city, no motorcycles, no cars, the bots without routes. */
  private build(): void {
    const { plan } = this.opts;
    this.physicsWorld = cityWorld(plan);
    this.npc = new NpcTraffic(this.physicsWorld.graph!, { seed: this.opts.seed });
    this.fleet = new BotFleet(plan);
    this.cars = [];
    this.carHits = [];
    this.obstacles = [];
    this.obstacleKey = "";
    this.routesAge = Infinity;
    this.travel = [];
    this.seqBeforeBot.clear();
    this.lastGameTick = -1;
    // The registry keeps its values over a new game; give them all to the new parts again.
    this.paramValues.clear();
  }

  /** Motorcycles and bots follow the roster of the match. */
  private seat(world: WorldState): void {
    const roster = this.opts.roster();
    const inGame = new Set(roster.map((r) => r.playerNo));
    for (const id of [...this.physicsWorld.bikes.keys()]) {
      if (inGame.has(id)) continue;
      removeBike(this.physicsWorld, id);
      this.fleet.removeBot(id);
    }
    const perTeam = new Map<number, number>();
    for (const r of roster) {
      const nth = perTeam.get(r.team) ?? 0;
      perTeam.set(r.team, nth + 1);
      if (!this.physicsWorld.bikes.has(r.playerNo)) {
        const store = this.opts.plan.stores[r.team]!.pickup;
        // The store corner is closed on the city side by its block: face the road along the nearer
        // outer edge. M3 radians, 0 = east: north is +PI/2 (contracts 0°), south is -PI/2 (contracts 180°).
        const north = store.z < this.opts.plan.world.size_m / 2;
        const heading = north ? Math.PI / 2 : -Math.PI / 2;
        // Second player of a team 5 m behind the first, still inside the free corner of the block.
        const p = fromContractPoint(store.x, store.z + (nth > 0 ? (north ? 5 : -5) : 0));
        addBike(this.physicsWorld, r.playerNo, { x: p.x, y: p.y, heading }, r.team);
      }
      this.physicsWorld.teams.set(r.playerNo, r.team); // the depot of this team is open for it
      const driving = this.fleet.bots.has(r.playerNo);
      if (r.botControlled && !driving) {
        this.seqBeforeBot.set(r.playerNo, world.controls[r.playerNo]!.seq);
        this.fleet.addBot(r.playerNo, r.team, { skill: this.param("physics.bot_skill", 0.5), seed: this.opts.seed + r.playerNo + 1 });
      } else if (!r.botControlled && driving) {
        // The person is back: the phone's numbers go on from where they were before the bot.
        this.fleet.removeBot(r.playerNo);
        const slot = world.controls[r.playerNo]!;
        slot.seq = this.seqBeforeBot.get(r.playerNo) ?? 0;
        slot.throttle = slot.brake = slot.steer = 0;
        this.seqBeforeBot.delete(r.playerNo);
      }
    }
  }

  private setObstacles(list: readonly ObstacleEntry[]): void {
    const key = list.map((o) => `${o.id}:${o.type}:${o.segment}:${o.lane}:${o.pos}`).join(",");
    if (key === this.obstacleKey) return;
    this.obstacleKey = key;
    this.obstacles = worldObstacles(this.physicsWorld, list);
    this.routesAge = Infinity; // new obstacles: new routes now
  }

  /** New routes and travel times when the obstacles changed, and once a second for the road speeds. */
  private routes(): void {
    if (++this.routesAge < ROUTE_EVERY_TICKS) return;
    this.routesAge = 0;
    this.fleet.update(this.obstacles, roadSpeeds(this.npc.graph, this.cars));
    const tables = this.fleet.planner.travelTimes();
    const ids = this.opts.plan.delivery_candidates.map((c) => c.id);
    this.travel = this.opts.plan.stores.map((s) => {
      const table = tables.find((t) => t.team === s.team);
      return ids.map((id) => table?.times_s[id] ?? Infinity);
    });
  }

  /** Gives changed M3 parameters to the physics and the bots; returns the changed traffic ones. */
  private readParams(): ReturnType<typeof trafficParamChanges> | null {
    const changed: Record<string, number> = {};
    for (const name of M3_PARAMS) {
      const value = this.param(name, NaN);
      if (Number.isNaN(value) || this.paramValues.get(name) === value) continue;
      this.paramValues.set(name, value);
      changed[name] = value;
    }
    if (Object.keys(changed).length === 0) return null;
    this.physicsWorld.params = applyParamChanges(this.physicsWorld.params, changed);
    if (changed["physics.bot_skill"] !== undefined) {
      for (const bot of this.fleet.bots.values()) bot.setSkill(skillFromLevel(changed["physics.bot_skill"]));
    }
    const traffic = trafficParamChanges(changed);
    return Object.keys(traffic).length > 0 ? traffic : null;
  }

  private param(name: string, fallback: number): number {
    try {
      return this.opts.params.get(name);
    } catch {
      return fallback;
    }
  }

  /** The poses in the coordinates of the contracts, index = player; (0, 0) for an empty place. */
  private poses(bikes: readonly BikeState[]): Pose[] {
    const poses: Pose[] = Array.from({ length: MAX_PLAYERS }, () => defaultPose());
    for (const b of bikes) {
      const p = toContractPoint(b);
      poses[b.id] = { x: p.x, z: p.z, heading: toContractHeading(b.heading), speed: b.speed, slip: b.slip, lean: b.lean, sliding: b.sliding, fallen: b.fallen };
    }
    return poses;
  }

  private bikes() {
    return [...this.physicsWorld.bikes.values()].sort((a, b) => a.id - b.id);
  }

  private neighbours(player: number, bikes: ReturnType<M3Adapter["bikes"]>): BotNeighbour[] {
    const me = this.physicsWorld.bikes.get(player)!;
    return [
      ...this.cars
        .filter((c) => Math.hypot(c.x - me.x, c.y - me.y) < CAR_NEAR_M)
        .map((c) => ({ x: c.x, y: c.y, speed: c.speed, length: c.length })),
      ...bikes
        .filter((o) => o.id !== player && !o.fallen && Math.hypot(o.x - me.x, o.y - me.y) < BIKE_NEAR_M)
        .map((o) => ({ x: o.x, y: o.y, speed: o.speed })),
    ];
  }

  private toM1Car(car: NpcCarPose): NpcCar {
    const c = toContractCar(car, this.npc.graph);
    return { id: c.id, x: c.x, z: c.z, heading: c.heading, speed: c.speed, lane: c.lane ?? 0, size: c.length };
  }
}
