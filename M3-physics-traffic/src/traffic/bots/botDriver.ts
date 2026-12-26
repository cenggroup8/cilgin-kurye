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
import { DEFAULT_BIKE_TUNING, maxWheelAngle } from '../../physics/bike/index.js';
import { obstacleShapes, obstacleSites } from '../../physics/collide/obstacles.js';
import { BARRIER_THICKNESS_M, BIKE_RADIUS_M } from '../../physics/collide/constants.js';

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
  /**
   * False: a store at a corner, reached from the road where the turn off comes right after the
   * intersection. The bot has to turn twice in a few metres there and misses the area at riding
   * speed, so that way is only taken when there is no other.
   */
  roomy: boolean;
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
  /**
   * When it stands, the bot may ride round it in the next lane. true: at once (a motorcycle, an
   * accident in one lane). false: never; it fills the road, the bot waits and then takes another
   * way. Missing: true for a motorcycle (no length); for a car, only after the bot has waited
   * `carPassAfterSeconds` behind it (it may be in a queue that moves on, or wait for the bot).
   */
  passable?: boolean;
  /** It never moves off (an accident in one lane): the bot changes lane in time, without stopping. */
  fixed?: boolean;
  /**
   * Radians, as BotPose.heading: where a car faces. Missing: the bot takes the way it last saw
   * the car move. A standing car whose heading is known is in the way only where the route
   * touches its body; one the bot never saw move counts as round, as long as it is long.
   */
  heading?: number;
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
   * when the brake is held at a standstill (0.05 m/s or less, for 0.5 s), so a bot that waits
   * must not hold it. Low, because without the brake it only slows by the drag (0.15/s) and
   * creeps on towards what it waits behind.
   */
  holdSpeed: number;
  /** Speed for turning round when the way on is behind the bot (a U turn fits the road), m/s. */
  turnRoundSpeed: number;
  /** Seconds behind a motorcycle that stands still before the bot rides round it. */
  passAfterSeconds: number;
  /** Seconds the bot keeps riding round once it started. */
  passSeconds: number;
  /**
   * Seconds behind a car that stands still before the bot rides round it too. An NPC car waits
   * for a motorcycle in front of it (M3-4), so a car that waits for the bot while the bot waits
   * for the car would only move off when M3-4 takes it away (40 s near a player).
   */
  carPassAfterSeconds: number;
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
  holdSpeed: 0.1,
  turnRoundSpeed: 2.5,
  passAfterSeconds: 2,
  passSeconds: 4,
  carPassAfterSeconds: 4,
};

/** Something slower than this counts as standing, m/s. */
const STANDING_MPS = 0.5;
/** Top speed while riding round something that stands, m/s. */
const PASS_SPEED_MPS = 4;
/** Road a bot wants on its edge before it turns off into a store's pickup area, m. */
const MIN_TURN_OFF_ROOM_M = 12;
/** Closer to the goal than this, a new route version does not change the bot's way, m. */
const KEEP_LAST_M = 40;
/** Turning round, things further in front than this are not in the way, m (centre to centre). */
const TURN_ROUND_REACH_M = 3;
/** Seconds pressed against what the bot rides round before it backs up. */
const PUSH_SECONDS = 0.6;
/** Seconds of backing up: 0.5 s standing with the brake (M3-1), then about 1.5 m back. */
const BACK_SECONDS = 1.6;
/** Free space wanted behind the bot before it backs up, m. */
const BACK_ROOM_M = 3;
/** Extra free space kept behind what stands, so that the bot can ride round it, m. */
const STILL_ROOM_M = 1.5;
/** Cars, motorcycles and blocks further away than this are not looked at, m. */
const NEAR_M = 45;
/** A fixed block in the lane closer than this along the route: the bot changes lane, m. */
const BLOCK_CHANGE_LANE_M = 20;
/** Seconds the bot stays in the next lane after the block is no longer ahead (it is beside it). */
const BLOCK_PASS_AFTER_S = 1.5;
/** Half the width of an NPC car (M3-4 CAR_WIDTH), m. */
const CAR_HALF_WIDTH_M = 0.9;
/** Free space between the route (the middle of the motorcycle) and the body of a standing car, m. */
const BODY_CLEAR_M = BIKE_RADIUS_M + 0.15;
/** Steps along the route when it is held against the body of a standing car, m. */
const BODY_STEP_M = 0.5;
/** A car seen this close to where a car was in the tick before is the same car, m. */
const SAME_CAR_M = 1;
/** A car faster than this drives (it moves where it faces), m/s. */
const CAR_DRIVES_MPS = 0.3;
/** Seconds standing right against something (closer than the bot can ride round) before it backs up. */
const CLOSE_BACK_SECONDS = 1.5;
/**
 * Free space kept in front of a barrier across the road (road work), m. The bot never rides
 * round one, so it needs no room for that, and a delivery point can be right at it (road work
 * closes a road in its middle, where its delivery point is).
 */
const BARRIER_GAP_M = 0.8;
/**
 * The way on turns more than this away from where the bot faces, rad: something in front of
 * its nose but off the route is in the way only until the bot has turned away from it.
 */
const TURN_AWAY_RAD = 0.5;
/** Closer to a barrier than this, the bot stands right against it, m. */
const BARRIER_TOUCH_M = 0.4;
/**
 * Middle of the motorcycle to the near end of a barrier when it stands in front of it, m: its
 * front and the free space kept (as targetSpeed() stops it).
 */
const BARRIER_STOP_M = 1 + BARRIER_GAP_M;
/**
 * Road work closes a road in its middle, and the delivery points are there too (M1 puts the
 * barrier up to about 1.2 m off the point). A barrier whose near end is up to this far before
 * the point: the bot stops in front of it, then creeps to within M1's 4 m of the point, m.
 */
const BARRIER_AT_POINT_M = 2.5;
/**
 * An accident in the bot's lane that ends less than this before the delivery point leaves no room
 * to come back into the lane behind it: the bot stops in front of the accident instead, m.
 */
const BACK_IN_LANE_M = 1.2;
/** Free space kept in front while it creeps to the point, m. */
const CREEP_ROOM_M = 0.6;
/** The same in front of a barrier or an accident, which never moves, m. */
const CREEP_ROOM_FIXED_M = 0.2;
/** M1 takes a package within game.delivery_radius_m (4 m at the start) of the point: the bot wants this, m. */
const DELIVER_NEAR_M = 3.2;
/** Speed for the last metres to a delivery point it stopped too far from (pushed off its lane), m/s. */
const CREEP_MPS = 1.2;
/** It creeps to the point only when the point is in front within this angle, rad (else it comes round). */
const CREEP_ANGLE = 1.0;
/** Arrived only when the route has at most arriveRadius + this left (a new way round can end where it starts), m. */
const ARRIVE_SLACK_M = 2;
/**
 * The delivery point is behind a barrier on the road that has it on its right: the bot comes
 * along the other side of the road and crosses over to it, starting this far before it, m.
 */
const CROSS_OVER_M = 14;
/** Then it needs this much free road behind the point, up to the near end of a barrier, m. */
const CROSS_OVER_ROOM_M = 1.5;
/**
 * A rider who reacts late must steer softly: when the motorcycle turns more than this part of its
 * heading error within the reaction time, it is past the right heading before the rider sees it,
 * and it weaves from one side of the road to the other. Riders of skill 0.5 (the usual bot) and up react fast
 * enough to steer fully at every speed.
 */
const STEER_DELAY_GAIN = 0.85;
/**
 * And it must look further ahead: for each second that it reacts later than the usual bot, this
 * many seconds of its way. Looking close by, it keeps weaving once it has started.
 */
const LATE_LOOK_AHEAD = 3;
const USUAL_REACTION_S = skillFromLevel(0.5).reactionS;

/** Something solid on a directed edge: its near and far end, distances along the edge. */
interface Stretch {
  from: number;
  to: number;
}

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
  /**
   * Solid obstacles of M1-4, where the physics puts them: an accident in one lane (ridden round)
   * and the barriers across the whole road (road work, an accident without a lane).
   */
  private blocks: BotNeighbour[] = [];
  /** The barriers across the road of each directed edge. */
  private barriers = new Map<number, Stretch[]>();
  /** Accidents in one lane of each directed edge, over their whole length. */
  private accidents = new Map<number, (Stretch & { id: number; lane: number })[]>();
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
    // The same solid shapes as in the physics, as long as the admin drew them. An accident in one
    // lane is a crashed car (a long one: a row of them) that fills the lane: the bot rides round
    // it in the other lane. The route planner only makes such a road slower.
    const graph = this.planner.graph;
    const across = new Set(obstacleSites(obstacles, graph).filter((site) => site.wholeRoad).map((site) => site.id));
    const roadOf = new Map(obstacles.map((o) => [o.id, o.roadId]));
    const shapes = obstacleShapes(obstacles, graph);
    this.blocks = [];
    this.accidents = new Map();
    for (const { id, box } of shapes.filter((shape) => !across.has(shape.id))) {
      this.blocks.push({ x: box.x, y: box.y, speed: 0, length: box.length, passable: true, fixed: true });
      for (const e of graph.edges) {
        if (e.roadId !== roadOf.get(id)) continue;
        const f = this.frames[e.id];
        const lane = Math.floor(((box.x - f.start.x) * f.right.x + (box.y - f.start.y) * f.right.y) / graph.laneWidth);
        if (lane < 0) continue; // the other direction of the road
        const s = (box.x - f.start.x) * f.dir.x + (box.y - f.start.y) * f.dir.y;
        const list = this.accidents.get(e.id) ?? [];
        this.accidents.set(e.id, list);
        const row = list.find((x) => x.id === id);
        if (row) {
          row.from = Math.min(row.from, s - box.length / 2);
          row.to = Math.max(row.to, s + box.length / 2);
        } else list.push({ id, lane, from: s - box.length / 2, to: s + box.length / 2 });
      }
    }
    // A barrier across the road closes it at that point: the route planner already keeps bots off
    // the road, but a bot on it (or with its goal on it) must not ride into the barrier. The bot
    // sees each end of it in every lane, as something that never moves and that it cannot ride round.
    this.barriers = new Map();
    // A closed junction is a barrier at that end of each of its roads.
    const junctions = obstacles.filter((o) => o.nodeId !== undefined);
    const ids = new Set(junctions.map((o) => o.id));
    const bars = [
      ...shapes.filter((shape) => across.has(shape.id) && !ids.has(shape.id)).map(({ id, box }) => ({ road: roadOf.get(id), node: undefined, box })),
      ...junctions.filter((o) => across.has(o.id) && o.type !== 'puddle').map((o) => ({ road: o.roadId, node: o.nodeId, box: { x: 0, y: 0, length: o.length! } })),
    ];
    for (const { road, node, box } of bars) {
      for (const e of graph.edges) {
        if (e.roadId !== road) continue;
        const f = this.frames[e.id];
        const s = node === undefined ? (box.x - f.start.x) * f.dir.x + (box.y - f.start.y) * f.dir.y : e.from === node ? 0 : f.length;
        const from = s - box.length / 2;
        const to = s + box.length / 2;
        this.barriers.set(e.id, [...(this.barriers.get(e.id) ?? []), { from, to }]);
        const ends = [from + BARRIER_THICKNESS_M / 2];
        if (box.length > BARRIER_THICKNESS_M) ends.push(to - BARRIER_THICKNESS_M / 2);
        for (const at of ends) {
          for (let lane = 0; lane < f.lanes; lane++) {
            const p = lanePoint(graph, f, lane, at);
            this.blocks.push({ x: p.x, y: p.y, speed: 0, length: BARRIER_THICKNESS_M, passable: false, fixed: true });
          }
        }
      }
    }
    const changed = this.planner.update(obstacles, roadSpeedsMps, params);
    if (changed) this.routeVersion++;
    return changed;
  }

  get version(): number {
    return this.routeVersion;
  }

  /** Solid obstacles closer than `radius` to p. */
  blocksNear(p: Vec2, radius: number): BotNeighbour[] {
    return this.blocks.filter((b) => Math.hypot(b.x - p.x, b.y - p.y) < radius);
  }

  /** The barriers across the road on this edge. */
  barriersOn(edgeId: number): readonly Stretch[] {
    return this.barriers.get(edgeId) ?? [];
  }

  /** The accidents in this lane of this edge. */
  accidentsIn(edgeId: number, lane: number): readonly Stretch[] {
    return (this.accidents.get(edgeId) ?? []).filter((a) => a.lane === lane);
  }

  /** A barrier across the road on this edge between `from` and `to` (distances along it). */
  barrierBetween(edgeId: number, from: number, to: number): boolean {
    return this.barriersOn(edgeId).some((b) => b.to > from && b.from < to);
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
   * With `left`, the edges that have the point on their left (the other side of the road).
   */
  approach(p: Vec2, maxSide: number, left = false): { edgeId: number; s: number; side: number }[] {
    const out: { edgeId: number; s: number; side: number }[] = [];
    for (const e of this.planner.graph.edges) {
      const f = this.frames[e.id];
      const dx = p.x - f.start.x;
      const dy = p.y - f.start.y;
      const s = dx * f.dir.x + dy * f.dir.y;
      const side = (dx * f.right.x + dy * f.right.y) * (left ? -1 : 1);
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
  /** A car that stands still keeps the bot at a stop. */
  private heldByCar = false;
  /** A fixed block (an accident) is in the lane a little ahead, or beside the bot. */
  private blockAhead = false;
  /** The bot rides round standing cars as well (it waited for one too long). */
  private passCars = false;
  /** The way on is behind the bot: it turns round. */
  private turningRound = false;
  /**
   * Turning, something stands too close in front for the turn: turning round, or turning away
   * from what is in front of the nose but off the route (the motorcycle cannot turn standing).
   */
  private tooCloseToTurn = false;
  /** Angle between where the bot faces and the way on, this tick, rad. */
  private headErr = 0;
  /** The last thing aheadOnPath() found was in front of the nose, not on the route. */
  private offRoute = false;
  /** Time pushing against something (throttle, no speed) while riding round it. */
  private pushTime = 0;
  /** Until this clock time the bot backs up a little, to get room to ride round. */
  private backUntil = -1;
  /** Time held up behind something that stands. */
  private blockedTime = 0;
  /** Time standing right against something (`blocked`). */
  private closeTime = 0;
  /** Until this clock time the bot rides round what stands in front, one lane to the left. */
  private passUntil = -1;
  /** Time standing at the delivery point without M1 taking the package. */
  private waitTime = 0;
  /** Speed of the motorcycle in this tick, for `control()`. */
  private speedNow = 0;
  /** The cars of the last tick, with the way each was last seen to move (null: never seen moving). */
  private seenCars: { x: number; y: number; heading: number | null }[] = [];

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
    const given = this.withHeadings(input.neighbours ?? []);

    if (pose.fallen) {
      // Wait for the penalty; keep the phase and plan, start again from the pose M1 gives back.
      this.stuckTime = 0;
      this.blockedTime = 0;
      this.closeTime = 0;
      this.passUntil = -1;
      this.backUntil = -1;
      this.pushTime = 0;
      this.delayed.length = 0;
      return this.control(0, 0, 0);
    }

    const goal = this.goalFor(input);
    if (!goal) return this.control(0, 1, 0);
    if (!this.path || !sameGoal(goal, this.goal)) {
      this.plan(pose, goal);
    } else if (this.routeVersion !== this.fleet.version) {
      if (this.path.length - this.progress > KEEP_LAST_M || this.endInAccident(goal)) {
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
    const { arriveRadius } = this.fleet.tuning;
    // At a delivery point, near the end of the route also along it: the way round that the bot
    // takes when M1 did not take the package comes back to the point and starts near its own
    // end, and the bot must ride it. (At the store waiting anywhere near the pickup is right.)
    const nearEnd = Math.hypot(end.x - pose.x, end.y - pose.y) < arriveRadius &&
      (goal.kind === 'store' || remaining < arriveRadius + ARRIVE_SLACK_M);
    const atGoal = nearEnd || remaining < 0.5;

    if (atGoal) {
      if (this.phase === 'toStore') this.phase = 'pickup';
      if (this.phase === 'toDelivery') this.phase = 'deliver';
    }
    if (this.phase === 'pickup' || this.phase === 'deliver') {
      this.stuckTime = 0;
      // Standing at the delivery point and M1 does not take the package: the bot is in the wrong
      // place, so it comes round again. (At the store waiting is right: M1 may have no point free.)
      if (this.phase === 'deliver') this.waitTime += dt;
      if (this.phase === 'deliver' && this.waitTime > this.fleet.tuning.deliverWaitSeconds) {
        this.waitTime = 0;
        this.phase = 'toDelivery';
        this.plan(pose, goal, true);
        return this.control(0, 1, 0);
      }
      // The end of the route is in the lane, the point at the edge of the road. Pushed off the
      // lane (up after a fall), the bot can stand at the end and still be too far for M1:
      // then it rides the last metres to the point slowly, when the point is in front.
      const point = this.phase === 'deliver' && goal.kind === 'delivery' ? this.fleet.candidatePoint(goal.id) : undefined;
      if (point && Math.hypot(point.x - pose.x, point.y - pose.y) > DELIVER_NEAR_M &&
          Math.abs(angleDiff(Math.atan2(point.y - pose.y, point.x - pose.x), pose.heading)) < CREEP_ANGLE) {
        if (this.roomInFront(pose, [...given, ...this.fleet.blocksNear(pose, NEAR_M)])) {
          const err = CREEP_MPS - pose.speed;
          return this.control(err > 0 ? Math.min(1, 0.3 * err + 0.2) : 0, err < -0.3 ? 0.3 : 0, this.steerTo(pose, point, dt));
        }
        return this.control(0, 1, 0);
      }
      return this.control(0, 1, this.steerTo(pose, end, dt));
    }
    this.waitTime = 0;

    // Look ahead point: further ahead when faster, and for a rider who reacts late.
    const tuning = this.fleet.tuning;
    const late = Math.max(0, this.skill.reactionS - USUAL_REACTION_S);
    const look = 3 + (0.6 + LATE_LOOK_AHEAD * late) * pose.speed;
    const passing = this.clock < this.passUntil;
    const target = passing ? this.leftOf(this.progress + look) : this.path.at(this.progress + look);
    const steer = this.steerTo(pose, target, dt);

    const neighbours = [...given, ...this.fleet.blocksNear(pose, NEAR_M)];
    const headErr = Math.abs(angleDiff(Math.atan2(target.y - pose.y, target.x - pose.x), pose.heading));
    this.turningRound = headErr > Math.PI / 2;
    this.headErr = headErr;
    // Backing up: the brake held at a standstill reverses the M3-1 motorcycle. Reversing turns
    // it the other way, so the steer is turned round to bring the front towards the next lane.
    if (this.clock < this.backUntil) {
      this.watchStuck(pose, false, dt);
      return this.control(0, 1, -steer, true);
    }
    let vTarget = this.targetSpeed(pose, remaining, neighbours, passing, passing && this.passCars);
    // The way on is to the side or behind: slow down so that the turn fits, instead of circling
    // round the look ahead point at a speed where the motorcycle cannot turn that tight.
    const k = clamp((headErr - 0.4) / 0.8, 0, 1);
    vTarget = Math.min(vTarget, vTarget + (tuning.turnRoundSpeed - vTarget) * k);

    const err = vTarget - pose.speed;
    const throttle = err > 0 ? Math.min(1, 0.3 * err + 0.2) : 0;
    // Something stands right in front: full brake, whatever the speed.
    // Wants to stand: brakes down to a stop instead of rolling on.
    const brake = this.blocked ? 1 : err < -0.5 ? Math.min(1, -0.25 * err) : vTarget < 0.2 && err < -0.1 ? 0.3 : 0;

    // Held up behind a motorcycle that does not move: ride round it in the next lane. Behind a
    // car that does not move: the same, but later (it may be in a queue that moves on soon).
    // (Standing, a tick without it, as after a new route, does not start the count again.)
    if ((this.heldByStanding || this.heldByCar) && pose.speed < STANDING_MPS) this.blockedTime += dt;
    else if (pose.speed >= STANDING_MPS) this.blockedTime = 0;
    const after = this.heldByCar ? tuning.carPassAfterSeconds : tuning.passAfterSeconds;
    if (this.blockedTime >= after) {
      this.blockedTime = 0;
      this.passUntil = this.clock + tuning.passSeconds;
      this.passCars = this.heldByCar;
    }
    // Riding round, but pressed against what it rides round (too close to turn out): back up
    // a little first, unless something is right behind.
    if (passing && throttle > 0.3 && pose.speed < 0.3) this.pushTime += dt;
    else this.pushTime = 0;
    if (this.pushTime >= PUSH_SECONDS && !this.somethingBehind(pose, neighbours)) {
      this.pushTime = 0;
      this.backUntil = this.clock + BACK_SECONDS;
      this.passUntil = this.backUntil + tuning.passSeconds;
    }
    // Standing right against something (up after a fall, or at the nose of a car that turned
    // into the bot's way): back up a little. A car that waits for the bot in front of it drives
    // on once the bot is out of its lane, and the bot gets room to ride round the rest.
    // Turning round, but something stands so close in front that the turn would touch it: the same.
    if ((this.blocked || this.tooCloseToTurn) && pose.speed < STANDING_MPS) this.closeTime += dt;
    else this.closeTime = 0;
    if (this.closeTime >= CLOSE_BACK_SECONDS && !this.somethingBehind(pose, neighbours)) {
      this.closeTime = 0;
      this.backUntil = this.clock + BACK_SECONDS;
    }
    // A block that fills the lane: in the next lane until a little after it.
    if (this.blockAhead) this.passUntil = Math.max(this.passUntil, this.clock + BLOCK_PASS_AFTER_S);

    this.watchStuck(pose, remaining > tuning.arriveRadius, dt);
    return this.control(throttle, brake, steer);
  }

  /** An accident came down on the place where the bot wants to stop for its delivery point. */
  private endInAccident(goal: Goal): boolean {
    if (goal.kind !== 'delivery' || !this.path) return false;
    const edgeId = this.pathEdges[this.pathEdges.length - 1];
    const f = this.fleet.frames[edgeId];
    const end = this.path.at(this.path.length);
    const s = (end.x - f.start.x) * f.dir.x + (end.y - f.start.y) * f.dir.y;
    return this.fleet.accidentsIn(edgeId, this.lane()).some((a) => a.from < s + BARRIER_STOP_M - 0.1 && a.to > s - BACK_IN_LANE_M);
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
    // A barrier across the road in front, on this edge: every way but one to a goal before it
    // would ride into it.
    const wayOnClosed = this.fleet.barrierBetween(here.edgeId, here.s, this.fleet.frames[here.edgeId].length);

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
      const wayTo = (target: Target): { edges: number[]; seconds: number } | null => {
        const e = graph.edges[target.edgeId];
        let way: { edges: number[]; seconds: number } | null = null;
        if (here.edgeId === target.edgeId && target.s > here.s + 2) {
          if (!this.fleet.barrierBetween(here.edgeId, here.s, target.s)) way = { edges: [], seconds: (target.s - here.s) / v };
        } else if (!wayOnClosed && !this.fleet.barrierBetween(target.edgeId, -1, target.s)) {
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
        return way;
      };
      let best: { edges: number[]; seconds: number; target: Target } | null = null;
      for (const roomyOnly of [true, false]) {
        for (const target of targets) {
          if (roomyOnly && !target.roomy) continue;
          const way = wayTo(target);
          if (way && (!best || way.seconds < best.seconds)) best = { ...way, target };
        }
        if (best) break;
      }
      if (!best && goal.kind === 'delivery') {
        // Every way to the point rides into a barrier: come along the other side of the road,
        // from its other end, and cross over to the point (as a rider would, to reach a door).
        for (const target of this.crossOverTargets(goal.id)) {
          const way = wayTo(target);
          if (way && (!best || way.seconds < best.seconds)) best = { ...way, target };
        }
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
    if (wayOnClosed && !turnBack && (route === null || route.length > 0)) {
      // Turn round and leave this road the other way.
      this.plan(pose, goal, true, from);
      return;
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
      // The point is at the edge of the road: stop in the lane next to it. Road work or an
      // accident in that lane right at the point: in front of it.
      return this.fleet.approach(p, graph.laneWidth * graph.roads[0].lanesPerDirection + 1)
        .map(({ edgeId, s }) => {
          const at = [
            ...this.fleet.barriersOn(edgeId).filter((b) => b.from > s - BARRIER_AT_POINT_M),
            ...this.fleet.accidentsIn(edgeId, this.lane()).filter((a) => a.to > s - BACK_IN_LANE_M),
          ].map((x) => x.from).filter((from) => from < s + BARRIER_STOP_M);
          return { edgeId, s: at.length > 0 ? Math.max(0, Math.min(...at) - BARRIER_STOP_M) : s, tail: [], roomy: true };
        });
    }
    const pk = this.fleet.pickup(goal.id);
    if (!pk) return [];
    // The pickup area is off the road: leave the lane before it and drive in to its middle.
    return this.fleet.approach(pk.at, 60).map(({ edgeId, s, side }) => {
      const f = this.fleet.frames[edgeId];
      const turnS = Math.max(0, s - Math.min(8, side - laneOff));
      const edgeOfRoad = { x: f.start.x + f.dir.x * s + f.right.x * (graph.laneWidth * graph.roads[0].lanesPerDirection + 1),
        y: f.start.y + f.dir.y * s + f.right.y * (graph.laneWidth * graph.roads[0].lanesPerDirection + 1) };
      return { edgeId, s: turnS, tail: [edgeOfRoad, pk.at], roomy: turnS >= MIN_TURN_OFF_ROOM_M };
    });
  }

  /**
   * The delivery point from the other side of the road: ride along that side, then cross over
   * to the lane next to the point. Only where no barrier is in the way up to the point.
   */
  private crossOverTargets(id: number): Target[] {
    const p = this.fleet.candidatePoint(id);
    if (!p) return [];
    const graph = this.fleet.planner.graph;
    const laneOff = (this.lane() + 0.5) * graph.laneWidth;
    return this.fleet.approach(p, graph.laneWidth * graph.roads[0].lanesPerDirection + 1, true)
      .filter(({ edgeId, s }) => !this.fleet.barrierBetween(edgeId, -1, s + CROSS_OVER_ROOM_M))
      .map(({ edgeId, s }) => {
        const f = this.fleet.frames[edgeId];
        const at = { x: f.start.x + f.dir.x * s - f.right.x * laneOff, y: f.start.y + f.dir.y * s - f.right.y * laneOff };
        return { edgeId, s: Math.max(0, s - CROSS_OVER_M), tail: [at], roomy: true };
      });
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

  private targetSpeed(
    pose: BotPose,
    remaining: number,
    neighbours: readonly BotNeighbour[],
    passing = false,
    passCars = false,
  ): number {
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
    this.heldByCar = false;
    this.blockAhead = false;
    this.tooCloseToTurn = false;
    for (const n of neighbours) {
      // A motorcycle that stands (a rider waiting at a store, one just up after a fall) is ridden
      // round. A standing car may block the road (a jam, an accident): wait, then a new route.
      const still = Math.abs(n.speed) < STANDING_MPS;
      const standing = still && (n.passable ?? n.length === undefined);
      if (n.fixed && standing) {
        const ahead = this.aheadOnPath(pose, n);
        // Not one behind the end of the route: the bot stops in front of it.
        if (ahead !== null && !this.offRoute && ahead < BLOCK_CHANGE_LANE_M) this.blockAhead = true;
      }
      // Riding round: what stands in the bot's lane is beside it now. In the way are what moves,
      // and what stands in the next lane, where the bot rides now.
      const ridingRound = passing && (standing || (passCars && still && n.passable === undefined));
      const ahead = ridingRound ? this.aheadInPassLane(n) : this.aheadOnPath(pose, n);
      if (ahead === null) continue;
      // Free space between the bot and the car, and the space the bot wants at its speed.
      const gap = ahead - 1 - (n.length ?? 2) / 2;
      // Behind what stands, room to ride round it later. Not at a barrier: never ridden round.
      const barrier = n.fixed === true && n.passable === false;
      const want = (barrier ? BARRIER_GAP_M : t.followGap + (still ? STILL_ROOM_M : 0)) + t.followHeadway * pose.speed;
      const carV = Math.max(0, n.speed);
      let vn: number;
      if (gap < (barrier ? BARRIER_TOUCH_M : 1)) {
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
      else if (still && n.passable === undefined && vn < STANDING_MPS) this.heldByCar = true;
      const turningAway = !ridingRound && this.offRoute && this.headErr > TURN_AWAY_RAD;
      if ((this.turningRound || turningAway) && vn < STANDING_MPS) this.tooCloseToTurn = true;
      v = Math.min(v, vn);
    }
    return Math.max(0, v);
  }

  /**
   * Distance along the route to something in the bot's lane in front, or null when it is
   * not in the way (behind, too far, or beside the route: the other lane or direction).
   */
  private aheadOnPath(pose: BotPose, n: BotNeighbour): number | null {
    this.offRoute = false;
    const near = Math.hypot(n.x - pose.x, n.y - pose.y);
    if (near > NEAR_M) return null;
    const hx = Math.cos(pose.heading);
    const hy = Math.sin(pose.heading);
    const along = (n.x - pose.x) * hx + (n.y - pose.y) * hy;
    if (this.path && standingCarBody(n)) {
      // A standing car that waits for the bot (it stands for a motorcycle in front of it) stays
      // there while the bot is in front: the bot rides past its nose when the route leaves room.
      const touch = this.touchAlong(n, (s) => this.path!.at(s));
      return touch === null ? null : touch + n.length / 2;
    }
    if (this.path) {
      const p = this.path.project(n, this.progress, NEAR_M);
      // A long car that crosses the route in an intersection is in the way with its whole body,
      // but only when it is in front of the bot. A car beside it, turning into the same road,
      // waits for the bot, and the two would wait for each other.
      if (p.offset < 1.2 + (n.length ?? 2) / 2 && p.s > this.progress && along > 1) return p.s - this.progress;
    }
    // Close by and straight in front (also when the route is not known). Turning round, only
    // what is so close that the turn would touch it: the bot turns away from the rest.
    const side = Math.abs(-(n.x - pose.x) * hy + (n.y - pose.y) * hx);
    const range = this.turningRound ? TURN_ROUND_REACH_M : 10;
    if (!(along > 0 && along < range && side < 1.6)) return null;
    this.offRoute = this.path !== null;
    return along;
  }

  /** Nothing right in front of the bot's nose, closer than CREEP_ROOM_M (CREEP_ROOM_FIXED_M to what never moves). */
  private roomInFront(pose: BotPose, neighbours: readonly BotNeighbour[]): boolean {
    const hx = Math.cos(pose.heading);
    const hy = Math.sin(pose.heading);
    return !neighbours.some((n) => {
      const along = (n.x - pose.x) * hx + (n.y - pose.y) * hy;
      const side = Math.abs(-(n.x - pose.x) * hy + (n.y - pose.y) * hx);
      return along > 0 && along - 1 - (n.length ?? 2) / 2 < (n.fixed ? CREEP_ROOM_FIXED_M : CREEP_ROOM_M) && side < 1.6;
    });
  }

  /** Something close behind the bot, where backing up would hit it. */
  private somethingBehind(pose: BotPose, neighbours: readonly BotNeighbour[]): boolean {
    const hx = Math.cos(pose.heading);
    const hy = Math.sin(pose.heading);
    return neighbours.some((n) => {
      const along = (n.x - pose.x) * hx + (n.y - pose.y) * hy;
      const side = Math.abs(-(n.x - pose.x) * hy + (n.y - pose.y) * hx);
      return along < 0 && along > -(BACK_ROOM_M + (n.length ?? 2) / 2) && side < 1.6;
    });
  }

  /** Distance along the route to something in the next lane (left), where the bot rides round. */
  private aheadInPassLane(n: BotNeighbour): number | null {
    if (!this.path) return null;
    if (standingCarBody(n)) {
      const touch = this.touchAlong(n, (s) => this.leftOf(s));
      return touch === null ? null : touch + n.length / 2;
    }
    const p = this.path.project(n, this.progress, NEAR_M);
    if (p.s <= this.progress) return null;
    const lane = this.leftOf(p.s);
    const side = Math.hypot(n.x - lane.x, n.y - lane.y);
    return side < this.fleet.planner.graph.laneWidth / 2 ? p.s - this.progress : null;
  }

  /**
   * Distance along the route to where the bot (riding along `line`) would come too close to the
   * body of a standing car, or null when the route leaves room all the way past it.
   */
  private touchAlong(n: CarBody, line: (s: number) => Vec2): number | null {
    const end = Math.min(this.path!.length, this.progress + NEAR_M);
    for (let s = this.progress + BODY_STEP_M; s <= end; s += BODY_STEP_M) {
      if (bodyDistance(line(s), n) < BODY_CLEAR_M) return s - this.progress;
    }
    return null;
  }

  /**
   * The cars of this tick, with their heading when M1 does not give it: the way the bot last
   * saw each car move. (A car moves less than SAME_CAR_M in a tick, and two cars are further apart.)
   */
  private withHeadings(neighbours: readonly BotNeighbour[]): BotNeighbour[] {
    const seen: { x: number; y: number; heading: number | null }[] = [];
    const out = neighbours.map((n) => {
      if (n.length === undefined || n.fixed) return n;
      let before: { x: number; y: number; heading: number | null } | undefined;
      let d = SAME_CAR_M;
      for (const c of this.seenCars) {
        const dc = Math.hypot(n.x - c.x, n.y - c.y);
        if (dc < d) {
          d = dc;
          before = c;
        }
      }
      let heading = n.heading ?? before?.heading ?? null;
      // Only a car that drives moves where it faces (a hit pushes a standing car sideways).
      if (n.heading === undefined && before && d > 1e-3 && Math.abs(n.speed) > CAR_DRIVES_MPS) {
        heading = Math.atan2(n.y - before.y, n.x - before.x);
      }
      seen.push({ x: n.x, y: n.y, heading });
      return heading === null || n.heading !== undefined ? n : { ...n, heading };
    });
    this.seenCars = seen;
    return out;
  }

  private steerTo(pose: BotPose, target: Vec2, dt: number): number {
    const want = Math.atan2(target.y - pose.y, target.x - pose.x);
    // Heading is counter clockwise; steer is positive to the right.
    const err = angleDiff(want, pose.heading);
    const raw = clamp((-err / this.fleet.tuning.maxSteerAngle) * this.steerShare(pose.speed), -1, 1);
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

  /** How much of the full steering this rider can use at this speed without weaving (STEER_DELAY_GAIN), 0 to 1. */
  private steerShare(speed: number): number {
    const v = Math.abs(speed);
    const turnRate = (v * maxWheelAngle(v, DEFAULT_BIKE_TUNING)) / DEFAULT_BIKE_TUNING.wheelbase / this.fleet.tuning.maxSteerAngle;
    return Math.min(1, STEER_DELAY_GAIN / Math.max(1e-9, turnRate * this.skill.reactionS));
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
      // Behind something it will ride round, it tries that first and turns round later.
      const held = this.heldByStanding || this.heldByCar;
      this.plan(pose, this.goal, this.stuckTries > (held ? 3 : 1));
    }
  }

  private gauss(): number {
    const u = Math.max(1e-12, this.rng.next());
    const v = this.rng.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  private control(throttle: number, brake: number, steer: number, reverse = false): BotControl {
    // Standing (or rolling back after a push): no brake. Held at a standstill, the brake of the
    // M3-1 motorcycle starts the reverse, and the bot would roll away from where it waits.
    if (!reverse && throttle === 0 && this.speedNow < this.fleet.tuning.holdSpeed) brake = 0;
    return { seq: ++this.seq, throttle: clamp(throttle, 0, 1), brake: clamp(brake, 0, 1), steer: clamp(steer, -1, 1) };
  }
}

/** A car that stands and whose heading is known: the bot can measure the room round its body. */
type CarBody = BotNeighbour & { length: number; heading: number };

function standingCarBody(n: BotNeighbour): n is CarBody {
  return n.length !== undefined && n.heading !== undefined && !n.fixed && Math.abs(n.speed) < STANDING_MPS;
}

/** Distance from p to the body of the car (a rectangle), 0 inside. */
function bodyDistance(p: Vec2, n: CarBody): number {
  const hx = Math.cos(n.heading);
  const hy = Math.sin(n.heading);
  const dx = p.x - n.x;
  const dy = p.y - n.y;
  const a = Math.abs(dx * hx + dy * hy) - n.length / 2;
  const b = Math.abs(-dx * hy + dy * hx) - CAR_HALF_WIDTH_M;
  return Math.hypot(Math.max(0, a), Math.max(0, b));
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
