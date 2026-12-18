/**
 * Bot drivers (M3-5).
 *
 * A bot reads the same game data as a human player sees and makes the same
 * control record that a phone sends (throttle, brake, steer, seq). M1 feeds
 * that record into the physics like any other control, so for M1 a bot and a
 * human look the same.
 *
 * State machine of one bot:
 *
 *   toStore ──(at store)──▶ pickup ──(M1 gives package)──▶ toDelivery
 *      ▲                                                       │
 *      └──(M1 takes package)── deliver ◀──(at delivery point)──┘
 *
 * "Return" is toStore again after a delivery. A fallen motorcycle sends empty
 * controls until M1 lifts it, then the bot goes on in the same state.
 *
 * Pickup and delivery are done by M1 when the motorcycle stands still inside
 * the area, so the bot only has to stop there.
 */
import type { Obstacle, Vec2 } from '../../common/types.js';
import { Rng } from '../../common/rng.js';
import { fromContractPoint } from '../../common/coords.js';
import { buildEdgeFrames, lanePoint, type EdgeFrame } from '../graph/laneGeometry.js';
import type { CityPlan } from '../graph/cityPlan.js';
import { RoutePlanner, type RouteParams } from '../routes/routePlanner.js';
import { angleDiff, buildPath, type Path } from './path.js';
import { checkSkill, skillFromLevel, type BotSkill } from './skill.js';

/**
 * The fields of contracts/city_plan.json that the bots read: the routing fields, and where
 * M1 gives a package (`stores[].pickup`) and puts a delivery point (`delivery_candidates[].side`,
 * at the edge of the road; M1-game-server/src/delivery/candidates.ts). Without them a bot stops
 * at the store's crossing and in the middle of the road, as before.
 */
export interface BotCityPlan extends CityPlan {
  stores: readonly { team: number; node: number; pickup?: { x: number; z: number; radius_m: number } }[];
  delivery_candidates: readonly { id: number; segment: number; t: number; side?: string }[];
}

/** Where a bot must go: a point next to the road, the edge it comes along, and the part off the road. */
interface Target {
  edgeId: number;
  /** Where the bot stops (or turns off the road) on that edge. */
  s: number;
  /** Points off the road after the edge, last one = the goal. */
  tail: Vec2[];
}

/** The record a phone sends (contracts/messages.md, `control`). */
export interface BotControl {
  seq: number;
  throttle: number;
  brake: number;
  steer: number;
}

/** What a bot needs to know about its own motorcycle. BikeState of the physics part fits. */
export interface BotPose {
  x: number;
  y: number;
  /** Radians, 0 = +x, counter clockwise positive (M3 coordinates). */
  heading: number;
  speed: number;
  fallen: boolean;
}

/** Something on the road the bot must not drive into (NPC car, other motorcycle). */
export interface BotNeighbour {
  x: number;
  y: number;
  speed: number;
  /** Length, metres (NPC cars have it). Missing: a motorcycle, about 2 m. */
  length?: number;
}

/** Game data of one bot for one tick, from M1. */
export interface BotTick {
  pose: BotPose;
  /** True while the bot carries a package. */
  carrying: boolean;
  /** Delivery candidate id of the bot's current order, or null when it has none. */
  delivery: number | null;
  neighbours?: readonly BotNeighbour[];
}

export type BotPhase = 'toStore' | 'pickup' | 'toDelivery' | 'deliver';

export interface BotTuning {
  /** Lane the bot rides in, 0 = next to the centre line. */
  lane: number;
  /** Seconds of standing still (while it should move) before the bot asks for a new route. */
  stuckSeconds: number;
  /** Distance to the goal that counts as arrived, metres. */
  arriveRadius: number;
  /** Comfortable braking, m/s². */
  brakeDecel: number;
  /** Speed for a right angle turn, m/s. */
  cornerSpeed: number;
  /** Bike max steer angle used to scale the steer output, radians. */
  maxSteerAngle: number;
  /** Seconds standing at a delivery point before the bot decides it is in the wrong place. */
  deliverWaitSeconds: number;
  /** Free space kept to a car in front when standing, metres. */
  followGap: number;
  /** Extra space for each m/s of the bot's speed (time gap), seconds. */
  followHeadway: number;
  /**
   * Below this speed the bot lets go of the brake, m/s. The motorcycle of M3-1 rolls back
   * when the brake is held at a standstill, so a bot that waits must not hold it.
   */
  holdSpeed: number;
  /** Speed for turning round when the way on is behind the bot (a U turn fits the road), m/s. */
  turnRoundSpeed: number;
  /** Seconds behind a motorcycle that stands still before the bot rides round it. */
  passAfterSeconds: number;
  /** Seconds the bot keeps riding round once it started. */
  passSeconds: number;
}

export const DEFAULT_BOT_TUNING: BotTuning = {
  lane: 1,
  stuckSeconds: 2.5,
  arriveRadius: 3,
  brakeDecel: 4,
  cornerSpeed: 5,
  maxSteerAngle: 0.6,
  deliverWaitSeconds: 4,
  followGap: 2,
  followHeadway: 0.8,
  holdSpeed: 0.3,
  turnRoundSpeed: 2.5,
  passAfterSeconds: 2,
  passSeconds: 4,
};

/** Something slower than this counts as standing, m/s. */
const STANDING_MPS = 0.5;
/** Top speed while riding round something that stands, m/s. */
const PASS_SPEED_MPS = 4;
/** Road a bot wants on its edge before it turns off into a store's pickup area, m. */
const MIN_TURN_OFF_ROOM_M = 12;
/** Closer to the goal than this, a new route version does not change the bot's way, m. */
const KEEP_LAST_M = 40;

interface Goal {
  /** Store node or delivery candidate. */
  kind: 'store' | 'delivery';
  id: number;
}

/**
 * Owns the route planner and every bot. M1 calls update() when obstacles or
 * road speeds change and tick() for each bot every tick.
 */
export class BotFleet {
  readonly planner: RoutePlanner;
  readonly frames: EdgeFrame[];
  readonly bots = new Map<number, BotDriver>();
  private readonly candidates: Map<number, { segment: number; t: number }>;
  private readonly storeNodes: Map<number, number>;
  /** Delivery points next to the road (M3 coordinates), when the plan gives their side. */
  private readonly candidatePoints = new Map<number, Vec2>();
  /** Pickup areas of the stores, by store node. */
  private readonly pickups = new Map<number, { at: Vec2; radius: number }>();
  private routeVersion = 0;

  constructor(plan: BotCityPlan, readonly tuning: BotTuning = DEFAULT_BOT_TUNING) {
    this.planner = new RoutePlanner(plan);
    this.frames = buildEdgeFrames(this.planner.graph);
    this.candidates = new Map(plan.delivery_candidates.map(({ id, segment, t }) => [id, { segment, t }]));
    this.storeNodes = new Map(plan.stores.map(({ team, node }) => [team, node]));
    // The same place as M1's candidatePositions(): the edge of the road on the point's side.
    const edge = plan.grid.lanes_per_direction * plan.grid.lane_width_m;
    const off: Record<string, [number, number]> = { N: [0, -edge], S: [0, edge], E: [edge, 0], W: [-edge, 0] };
    for (const c of plan.delivery_candidates) {
      const seg = plan.segments.find((g) => g.id === c.segment);
      const a = seg && plan.nodes.find((n) => n.id === seg.a);
      const b = seg && plan.nodes.find((n) => n.id === seg.b);
      const o = c.side ? off[c.side] : undefined;
      if (!a || !b || !o) continue;
      this.candidatePoints.set(c.id, fromContractPoint(a.x + (b.x - a.x) * c.t + o[0], a.z + (b.z - a.z) * c.t + o[1]));
    }
    for (const st of plan.stores) {
      if (st.pickup) this.pickups.set(st.node, { at: fromContractPoint(st.pickup.x, st.pickup.z), radius: st.pickup.radius_m });
    }
  }

  /** Obstacle list or road speeds changed. Bots get new routes when a route may be different. */
  update(obstacles: readonly Obstacle[], roadSpeedsMps?: ReadonlyMap<number, number>, params?: Partial<RouteParams>): boolean {
    const changed = this.planner.update(obstacles, roadSpeedsMps, params);
    if (changed) this.routeVersion++;
    return changed;
  }

  get version(): number {
    return this.routeVersion;
  }

  addBot(player: number, team: number, opts: { skill?: number | BotSkill; seed?: number } = {}): BotDriver {
    const store = this.storeNodes.get(team);
    if (store === undefined) throw new Error('No store for team ' + team);
    const bot = new BotDriver(this, player, store, opts.skill ?? 0.5, opts.seed ?? player + 1);
    this.bots.set(player, bot);
    return bot;
  }

  removeBot(player: number): void {
    this.bots.delete(player);
  }

  /** Route changes of all bots (traffic metric). */
  routeChanges(): number {
    let n = 0;
    for (const bot of this.bots.values()) n += bot.routeChanges;
    return n;
  }

  candidate(id: number): { segment: number; t: number } | undefined {
    return this.candidates.get(id);
  }

  /** Delivery point next to the road, or undefined when the plan has no side for it. */
  candidatePoint(id: number): Vec2 | undefined {
    return this.candidatePoints.get(id);
  }

  pickup(storeNode: number): { at: Vec2; radius: number } | undefined {
    return this.pickups.get(storeNode);
  }

  /**
   * The edge to come along so that the point is on the right (traffic drives on the right, so
   * the bot rides on that side), and where on it to stop. Null when no road passes the point.
   */
  approach(p: Vec2, maxSide: number): { edgeId: number; s: number; side: number }[] {
    const out: { edgeId: number; s: number; side: number }[] = [];
    for (const e of this.planner.graph.edges) {
      const f = this.frames[e.id];
      const dx = p.x - f.start.x;
      const dy = p.y - f.start.y;
      const s = dx * f.dir.x + dy * f.dir.y;
      const side = dx * f.right.x + dy * f.right.y;
      if (s < 0 || s > f.length || side <= 0 || side > maxSide) continue;
      out.push({ edgeId: e.id, s, side });
    }
    return out.sort((a, b) => a.side - b.side);
  }
}

export class BotDriver {
  phase: BotPhase = 'toStore';
  /** Number of times the route was changed after the first one (metric). */
  routeChanges = 0;
  skill: BotSkill;

  private seq = 0;
  private path: Path | null = null;
  private pathEdges: number[] = [];
  private goal: Goal | null = null;
  private progress = 0;
  private routeVersion = -1;
  private stuckTime = 0;
  private stuckTries = 0;
  private readonly rng: Rng;
  /** Steer commands waiting for the reaction time, oldest first. */
  private readonly delayed: { t: number; steer: number }[] = [];
  private clock = 0;
  /** Something is right in front this tick. */
  private blocked = false;
  /** A motorcycle that stands still keeps the bot at a stop (a rider waiting in its way). */
  private heldByStanding = false;
  /** Time held up behind something that stands. */
  private blockedTime = 0;
  /** Until this clock time the bot rides round what stands in front, one lane to the left. */
  private passUntil = -1;
  /** Time standing at the delivery point without M1 taking the package. */
  private waitTime = 0;
  /** Speed of the motorcycle in this tick, for `control()`. */
  private speedNow = 0;

  constructor(
    private readonly fleet: BotFleet,
    readonly player: number,
    readonly storeNode: number,
    skill: number | BotSkill,
    seed: number,
  ) {
    this.skill = typeof skill === 'number' ? skillFromLevel(skill) : checkSkill(skill);
    this.rng = new Rng(seed);
  }

  setSkill(skill: number | BotSkill): void {
    this.skill = typeof skill === 'number' ? skillFromLevel(skill) : checkSkill(skill);
  }

  /** The current path, for the debug page. */
  get currentPath(): Path | null {
    return this.path;
  }

  /** Directed edges of the current route, the edge the bot is on first. */
  get routeEdges(): readonly number[] {
    return this.pathEdges;
  }

  tick(input: BotTick, dt: number): BotControl {
    this.clock += dt;
    const { pose } = input;
    this.speedNow = pose.speed;
    this.updatePhase(input);

    if (pose.fallen) {
      // Wait for the penalty; keep the phase and plan, start again from the pose M1 gives back.
      this.stuckTime = 0;
      this.blockedTime = 0;
      this.passUntil = -1;
      this.delayed.length = 0;
      return this.control(0, 0, 0);
    }

    const goal = this.goalFor(input);
    if (!goal) return this.control(0, 1, 0);
    if (!this.path || !sameGoal(goal, this.goal)) {
      this.plan(pose, goal);
    } else if (this.routeVersion !== this.fleet.version) {
      if (this.path.length - this.progress > KEEP_LAST_M) {
        // New road speeds or obstacles: a new way from the road the bot is on now. Looking for
        // the nearest road again would, in an intersection, often pick a road beside or behind it.
        this.plan(pose, goal, false, this.onPath(pose));
      } else {
        // The last metres: keep the way. The bot may already be turning off into the store,
        // a few metres past where a new plan would start that turn, and would go round the block.
        this.routeVersion = this.fleet.version;
      }
    }
    if (!this.path) return this.control(0, 1, 0);

    const proj = this.path.project(pose, this.progress);
    this.progress = proj.s;
    const remaining = this.path.length - this.progress;
    const end = this.path.at(this.path.length);
    const atGoal = Math.hypot(end.x - pose.x, end.y - pose.y) < this.fleet.tuning.arriveRadius || remaining < 0.5;

    if (atGoal) {
      if (this.phase === 'toStore') this.phase = 'pickup';
      if (this.phase === 'toDelivery') this.phase = 'deliver';
    }
    if (this.phase === 'pickup' || this.phase === 'deliver') {
      this.stuckTime = 0;
      // Standing at the delivery point and M1 does not take the package: the bot is in the wrong
      // place, so it comes round again. (At the store waiting is right: M1 may have no point free.)
      if (this.phase === 'deliver' && pose.speed < 0.5) this.waitTime += dt;
      if (this.phase === 'deliver' && this.waitTime > this.fleet.tuning.deliverWaitSeconds) {
        this.waitTime = 0;
        this.phase = 'toDelivery';
        this.plan(pose, goal, true);
        return this.control(0, 1, 0);
      }
      return this.control(0, 1, this.steerTo(pose, end, dt));
    }
    this.waitTime = 0;

    // Look ahead point: further ahead when faster.
    const tuning = this.fleet.tuning;
    const look = 3 + 0.6 * pose.speed;
    const passing = this.clock < this.passUntil;
    const target = passing ? this.leftOf(this.progress + look) : this.path.at(this.progress + look);
    const steer = this.steerTo(pose, target, dt);

    let vTarget = this.targetSpeed(pose, remaining, input.neighbours ?? [], passing);
    // The way on is to the side or behind: slow down so that the turn fits, instead of circling
    // round the look ahead point at a speed where the motorcycle cannot turn that tight.
    const headErr = Math.abs(angleDiff(Math.atan2(target.y - pose.y, target.x - pose.x), pose.heading));
    const k = clamp((headErr - 0.4) / 0.8, 0, 1);
    vTarget = Math.min(vTarget, vTarget + (tuning.turnRoundSpeed - vTarget) * k);

    const err = vTarget - pose.speed;
    const throttle = err > 0 ? Math.min(1, 0.3 * err + 0.2) : 0;
    // Something stands right in front: full brake, whatever the speed.
    const brake = this.blocked ? 1 : err < -0.5 ? Math.min(1, -0.25 * err) : 0;

    // Held up behind a motorcycle that does not move: ride round it in the next lane.
    if (this.heldByStanding && pose.speed < STANDING_MPS) this.blockedTime += dt;
    else this.blockedTime = 0;
    if (this.blockedTime >= tuning.passAfterSeconds) {
      this.blockedTime = 0;
      this.passUntil = this.clock + tuning.passSeconds;
    }

    this.watchStuck(pose, remaining > tuning.arriveRadius, dt);
    return this.control(throttle, brake, steer);
  }

  /** Where the bot is on its route: the road the path says, not the nearest one. */
  private onPath(pose: BotPose): { edgeId: number; s: number } | undefined {
    const edgeId = this.path?.edgeAt(this.progress);
    if (edgeId === undefined) return undefined;
    const f = this.fleet.frames[edgeId];
    const s = (pose.x - f.start.x) * f.dir.x + (pose.y - f.start.y) * f.dir.y;
    return { edgeId, s: clamp(s, 0, f.length) };
  }

  /** The point of the path at s, moved one lane to the left (to ride round something). */
  private leftOf(s: number): Vec2 {
    const path = this.path!;
    const p = path.at(s);
    const q = path.at(s + 1);
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 1e-6) return p;
    const w = this.fleet.planner.graph.laneWidth;
    return { x: p.x - ((q.y - p.y) / len) * w, y: p.y + ((q.x - p.x) / len) * w };
  }

  private updatePhase({ carrying, delivery }: BotTick): void {
    if (carrying && delivery !== null) {
      if (this.phase === 'toStore' || this.phase === 'pickup') this.phase = 'toDelivery';
    } else if (!carrying) {
      if (this.phase === 'toDelivery' || this.phase === 'deliver') this.phase = 'toStore';
    }
  }

  private goalFor({ carrying, delivery }: BotTick): Goal | null {
    if (this.phase === 'toDelivery' || this.phase === 'deliver') {
      return carrying && delivery !== null ? { kind: 'delivery', id: delivery } : null;
    }
    return { kind: 'store', id: this.storeNode };
  }

  /**
   * Finds a route from where the motorcycle is now to the goal. With `turnBack` the bot
   * turns round on its road and leaves it at the other end by another road, so it does
   * not drive into the same block again. `from` is the road the bot is on, when it knows it.
   */
  private plan(pose: BotPose, goal: Goal, turnBack = false, from?: { edgeId: number; s: number }): void {
    const { planner } = this.fleet;
    const graph = planner.graph;
    let here = from ?? this.locate(pose);
    let avoidRoad: number | undefined;
    if (turnBack) {
      const back = graph.edges[here.edgeId].reverseId;
      avoidRoad = graph.edges[here.edgeId].roadId;
      here = { edgeId: back, s: Math.max(0, this.fleet.frames[back].length - here.s) };
    }
    const startNode = graph.edges[here.edgeId].to;

    let route: number[] | null = null;
    let endS: number | undefined;
    let tail: Vec2[] = [];
    const targets = this.targets(goal);
    if (targets.length > 0) {
      // Come along the edge that has the goal on its right, stop there (or turn off into the store).
      const v = this.skill.maxSpeedMps;
      // Every way but the one straight on along this edge first rides the rest of it. Without
      // this a goal just ahead looked slower than one round the next corner.
      const restOfEdge = Math.max(0, this.fleet.frames[here.edgeId].length - here.s) / v;
      let best: { edges: number[]; seconds: number; target: Target } | null = null;
      for (const target of targets) {
        const e = graph.edges[target.edgeId];
        let way: { edges: number[]; seconds: number } | null = null;
        if (here.edgeId === target.edgeId && target.s > here.s + 2) {
          way = { edges: [], seconds: (target.s - here.s) / v };
        } else {
          const starts = avoidRoad === undefined
            ? [{ node: startNode, incoming: here.edgeId, first: [] as number[], extra: 0 }]
            : graph.outgoing(startNode).filter((o) => o.roadId !== avoidRoad).map((o) => ({
              node: o.to, incoming: o.id, first: [o.id], extra: this.fleet.frames[o.id].length / v,
            }));
          for (const st of starts) {
            const r = st.node === e.from ? { edgeIds: [], seconds: 0 } : planner.route(st.node, e.from, st.incoming);
            if (!r) continue;
            const seconds = restOfEdge + st.extra + r.seconds + target.s / v;
            if (!way || seconds < way.seconds) way = { edges: [...st.first, ...r.edgeIds, target.edgeId], seconds };
          }
        }
        if (way && (!best || way.seconds < best.seconds)) best = { ...way, target };
      }
      if (best) {
        route = best.edges;
        endS = best.target.s;
        tail = best.target.tail;
      }
    } else {
      const c = goal.kind === 'delivery' ? this.fleet.candidate(goal.id) : undefined;
      const search = (node: number, incoming: number) => goal.kind === 'store'
        ? planner.route(node, goal.id, incoming)
        : planner.routeToCandidate(node, goal.id);
      let r = search(startNode, here.edgeId);
      if (avoidRoad !== undefined && r && r.edgeIds.length > 0 && graph.edges[r.edgeIds[0]].roadId === avoidRoad) {
        // The best way goes back onto the blocked road: take the best way that starts on another road.
        r = null;
        let best = Infinity;
        for (const e of graph.outgoing(startNode)) {
          if (e.roadId === avoidRoad) continue;
          const rest = search(e.to, e.id);
          const seconds = rest ? rest.seconds + this.fleet.frames[e.id].length / this.skill.maxSpeedMps : Infinity;
          if (rest && seconds < best) {
            best = seconds;
            r = { edgeIds: [e.id, ...rest.edgeIds], seconds };
          }
        }
      }
      if (goal.kind === 'store') {
        route = r?.edgeIds ?? null;
      } else {
        if (c && r) {
          route = r.edgeIds;
          const last = route[route.length - 1];
          // The candidate may be on the edge the bot is on right now.
          const onHere = graph.edges[here.edgeId].roadId === c.segment;
          if (onHere) {
            const s = here.edgeId % 2 === 0 ? c.t : 1 - c.t;
            const atS = s * this.fleet.frames[here.edgeId].length;
            if (atS > here.s + 2) route = [];
          }
          const lastId = route.length > 0 ? last : here.edgeId;
          const f = c.t * this.fleet.frames[lastId].length;
          endS = lastId % 2 === 0 ? f : this.fleet.frames[lastId].length - f;
        }
      }
    }
    const old = this.pathEdges;
    if (route === null) {
      this.path = null;
      this.pathEdges = [];
    } else {
      const edges = [here.edgeId, ...route];
      this.path = buildPath(graph, this.fleet.frames, edges, this.lane(), {
        start: { x: pose.x, y: pose.y },
        startEdgeS: here.s,
        endS: route.length === 0 ? Math.max(here.s, endS ?? 0) : endS,
        tail,
      });
      this.pathEdges = edges;
    }
    // A new goal is not a route change; a new way to the same goal is.
    if (sameGoal(goal, this.goal) && old.length > 0 && !sameTail(old, this.pathEdges)) this.routeChanges++;
    this.goal = goal;
    this.progress = 0;
    this.routeVersion = this.fleet.version;
  }

  /**
   * Where the goal is next to the road, when the plan says it: a delivery point at the edge of
   * the road on its side, or the store's pickup area beside its crossing.
   */
  private targets(goal: Goal): Target[] {
    const graph = this.fleet.planner.graph;
    const laneOff = (this.lane() + 0.5) * graph.laneWidth;
    if (goal.kind === 'delivery') {
      const p = this.fleet.candidatePoint(goal.id);
      if (!p) return [];
      // The point is at the edge of the road: stop in the lane next to it.
      return this.fleet.approach(p, graph.laneWidth * graph.roads[0].lanesPerDirection + 1)
        .map(({ edgeId, s }) => ({ edgeId, s, tail: [] }));
    }
    const pk = this.fleet.pickup(goal.id);
    if (!pk) return [];
    // The pickup area is off the road: leave the lane before it and drive in to its middle.
    const all = this.fleet.approach(pk.at, 60).map(({ edgeId, s, side }) => {
      const f = this.fleet.frames[edgeId];
      const turnS = Math.max(0, s - Math.min(8, side - laneOff));
      const edgeOfRoad = { x: f.start.x + f.dir.x * s + f.right.x * (graph.laneWidth * graph.roads[0].lanesPerDirection + 1),
        y: f.start.y + f.dir.y * s + f.right.y * (graph.laneWidth * graph.roads[0].lanesPerDirection + 1) };
      return { edgeId, s: turnS, tail: [edgeOfRoad, pk.at] };
    });
    // A store at a corner can be reached from two roads. On the one where the turn off comes
    // right after the intersection the bot has to turn twice in a few metres and misses the
    // area at riding speed, so that way is only taken when there is no other.
    const roomy = all.filter((t) => t.s >= MIN_TURN_OFF_ROOM_M);
    return roomy.length > 0 ? roomy : all;
  }

  private lane(): number {
    const lanes = this.fleet.planner.graph.roads[0]?.lanesPerDirection ?? 1;
    return Math.min(lanes - 1, this.fleet.tuning.lane);
  }

  /** The directed edge the motorcycle is on (or nearest to), facing its heading. */
  private locate(pose: BotPose): { edgeId: number; s: number } {
    const graph = this.fleet.planner.graph;
    let best = { edgeId: 0, s: 0, cost: Infinity };
    const dirX = Math.cos(pose.heading);
    const dirY = Math.sin(pose.heading);
    for (const e of graph.edges) {
      const f = this.fleet.frames[e.id];
      const a = lanePoint(graph, f, this.lane(), 0);
      const t = (pose.x - a.x) * f.dir.x + (pose.y - a.y) * f.dir.y;
      const s = Math.min(f.length, Math.max(-graph.intersectionHalfSize * 2, t));
      const px = a.x + f.dir.x * s;
      const py = a.y + f.dir.y * s;
      const dist = Math.hypot(pose.x - px, pose.y - py);
      const facing = dirX * f.dir.x + dirY * f.dir.y;
      const cost = dist + (1 - facing) * 8 + (t > f.length ? 50 : 0);
      if (cost < best.cost) best = { edgeId: e.id, s: Math.max(0, s), cost };
    }
    return { edgeId: best.edgeId, s: best.s };
  }

  private targetSpeed(pose: BotPose, remaining: number, neighbours: readonly BotNeighbour[], passing = false): number {
    const t = this.fleet.tuning;
    let v = passing ? Math.min(PASS_SPEED_MPS, this.skill.maxSpeedMps) : this.skill.maxSpeedMps;
    // Stop at the goal: v² = 2·a·d.
    v = Math.min(v, Math.sqrt(2 * t.brakeDecel * Math.max(0, remaining - 1)));
    // Slow down before corners.
    if (this.path) {
      const ahead = Math.max(8, (pose.speed * pose.speed) / (2 * t.brakeDecel) + 6);
      const turn = this.path.turnAhead(this.progress, ahead);
      if (turn > 0.3) v = Math.min(v, t.cornerSpeed + (this.skill.maxSpeedMps - t.cornerSpeed) * Math.max(0, 1 - turn / (Math.PI / 2)));
    }
    // Keep a gap to what is in front (a simple car following rule). "In front" is measured
    // along the bot's own route, so a car in the next road after a turn is seen in time.
    this.blocked = false;
    this.heldByStanding = false;
    for (const n of neighbours) {
      // A motorcycle that stands (a rider waiting at a store, one just up after a fall) is ridden
      // round. A standing car may block the road (a jam, an accident): wait, then a new route.
      const standing = Math.abs(n.speed) < STANDING_MPS && n.length === undefined;
      // Riding round: what stands is beside the bot now, only what moves can be in the way.
      if (passing && standing) continue;
      const ahead = this.aheadOnPath(pose, n);
      if (ahead === null) continue;
      // Free space between the bot and the car, and the space the bot wants at its speed.
      const gap = ahead - 1 - (n.length ?? 2) / 2;
      const want = t.followGap + t.followHeadway * pose.speed;
      const carV = Math.max(0, n.speed);
      let vn: number;
      if (gap < 1) {
        this.blocked = true;
        vn = 0;
      } else if (gap < want) {
        // Too close: fall back behind the car.
        vn = carV * (gap / want);
      } else {
        // Room to close in: as fast as still lets it brake down to the car's speed in time.
        vn = carV + Math.sqrt(2 * t.brakeDecel * (gap - want));
      }
      if (standing && vn < STANDING_MPS) this.heldByStanding = true;
      v = Math.min(v, vn);
    }
    return Math.max(0, v);
  }

  /**
   * Distance along the route to something in the bot's lane in front, or null when it is
   * not in the way (behind, too far, or beside the route: the other lane or direction).
   */
  private aheadOnPath(pose: BotPose, n: BotNeighbour): number | null {
    const near = Math.hypot(n.x - pose.x, n.y - pose.y);
    if (near > 45) return null;
    if (this.path) {
      const p = this.path.project(n, this.progress, 45);
      // A long car that crosses the route in an intersection is in the way with its whole body.
      if (p.offset < 1.2 + (n.length ?? 2) / 2 && p.s > this.progress) return p.s - this.progress;
    }
    // Close by and straight in front (also when the route is not known).
    const hx = Math.cos(pose.heading);
    const hy = Math.sin(pose.heading);
    const along = (n.x - pose.x) * hx + (n.y - pose.y) * hy;
    const side = Math.abs(-(n.x - pose.x) * hy + (n.y - pose.y) * hx);
    return along > 0 && along < 10 && side < 1.6 ? along : null;
  }

  private steerTo(pose: BotPose, target: Vec2, dt: number): number {
    const want = Math.atan2(target.y - pose.y, target.x - pose.x);
    // Heading is counter clockwise; steer is positive to the right.
    const err = angleDiff(want, pose.heading);
    const raw = clamp(-err / this.fleet.tuning.maxSteerAngle, -1, 1);
    const noisy = raw + this.gauss() * this.skill.steerNoise;
    this.delayed.push({ t: this.clock, steer: noisy });
    let out = this.delayed[0].steer;
    while (this.delayed.length > 1 && this.delayed[1].t <= this.clock - this.skill.reactionS + 1e-9) {
      this.delayed.shift();
      out = this.delayed[0].steer;
    }
    if (this.skill.reactionS <= dt / 2) out = noisy;
    return clamp(out, -1, 1);
  }

  /** Standing still before the goal, for any reason (a wall, a stopped car), counts as stuck. */
  private watchStuck(pose: BotPose, wantsToMove: boolean, dt: number): void {
    if (pose.speed < 0.5 && wantsToMove) this.stuckTime += dt;
    else {
      this.stuckTime = 0;
      if (pose.speed > 3) this.stuckTries = 0;
    }
    if (this.stuckTime >= this.fleet.tuning.stuckSeconds && this.goal) {
      this.stuckTime = 0;
      this.stuckTries++;
      // First try: a new route from here. Then: turn round and leave this road by another one.
      this.plan(pose, this.goal, this.stuckTries > 1);
    }
  }

  private gauss(): number {
    const u = Math.max(1e-12, this.rng.next());
    const v = this.rng.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  private control(throttle: number, brake: number, steer: number): BotControl {
    // Standing (or rolling back after a push): no brake. Held at a standstill, the brake of the
    // M3-1 motorcycle starts the reverse, and the bot would roll away from where it waits.
    if (throttle === 0 && this.speedNow < this.fleet.tuning.holdSpeed) brake = 0;
    return { seq: ++this.seq, throttle: clamp(throttle, 0, 1), brake: clamp(brake, 0, 1), steer: clamp(steer, -1, 1) };
  }
}

function sameGoal(a: Goal | null, b: Goal | null): boolean {
  return !!a && !!b && a.kind === b.kind && a.id === b.id;
}

/** Same remaining way: the new edge list is the end of the old one. */
function sameTail(old: readonly number[], next: readonly number[]): boolean {
  if (next.length > old.length) return false;
  const off = old.length - next.length;
  return next.every((e, i) => e === old[off + i]);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
