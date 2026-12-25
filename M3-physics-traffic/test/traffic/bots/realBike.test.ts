/**
 * Bots on the M3-1 motorcycle (I5, #160). The other bot tests use a small kinematic bike;
 * these ride the real one in the city world, as in the game: it rolls back when the brake is
 * held at a standstill, turns tight only when slow, and the route planner gets new road speeds
 * every second.
 */
import { describe, expect, it } from 'vitest';
import { fromContractPoint } from '../../../src/common/coords.js';
import { CITY_STAGES, addBike, cityWorld, stepPhysics, type PhysicsWorld } from '../../../src/physics/index.js';
import type { Obstacle } from '../../../src/common/types.js';
import { BotFleet, type BotControl, type BotDriver, type BotNeighbour, type BotPose } from '../../../src/traffic/bots/index.js';
import { lanePoint } from '../../../src/traffic/graph/laneGeometry.js';
import { CITY_PLAN as plan } from '../../fakes/cityPlan.js';
import { candidatePoints, DELIVERY_RADIUS_M, STOP_SPEED_MPS } from './m1Rules.js';

const DT = 1 / 30;

/** One motorcycle of M3-1 alone in the city world. */
class CityBike implements BotPose {
  readonly world: PhysicsWorld = cityWorld(plan);
  /** Obstacles of M1, solid for the motorcycle as in the game. */
  obstacles: Obstacle[] = [];
  private tickNo = 0;

  constructor(pose: { x: number; y: number; heading: number }) {
    addBike(this.world, 0, pose);
  }

  private get bike() {
    return this.world.bikes.get(0)!;
  }
  get x() { return this.bike.x; }
  get y() { return this.bike.y; }
  get heading() { return this.bike.heading; }
  get speed() { return this.bike.speed; }
  get fallen() { return this.bike.fallen; }

  step(control: BotControl) {
    return stepPhysics(this.world, {
      tick: this.tickNo++, dt: DT, bikes: [{ player: 0, speedFactor: 1, control }],
      obstacles: this.obstacles, npcCars: [], quake: null, fall: [], standUp: [],
    }, CITY_STAGES).events;
  }
}

function pickupOf(team: number) {
  const p = plan.stores[team].pickup;
  return { at: fromContractPoint(p.x, p.z), radius: p.radius_m };
}

/** A motorcycle in the middle of the store's pickup area, looking into the city. */
function atStore(team: number): CityBike {
  const { at } = pickupOf(team);
  return new CityBike({ x: at.x, y: at.y, heading: team % 2 ? Math.PI : 0 });
}

/** New road speeds every second, as the game gives them, so the bots plan again and again. */
function roadSpeedsEverySecond(fleet: BotFleet, t: number): void {
  if (Math.round(t / DT) % 30 !== 0) return;
  const v = Math.round(t) % 2 === 0 ? 6 : 10;
  fleet.update([], new Map(fleet.planner.graph.roads.map((r) => [r.id, v])));
}

interface Leg {
  /** Length of the route the bot planned when the leg began, m. */
  planned: number;
  /** Way the motorcycle really rode, m. */
  ridden: number;
}

/** M1's pickup and delivery rules with the M3-1 motorcycle; returns every leg of the ride. */
function rideWithM1(fleet: BotFleet, bot: BotDriver, bike: CityBike, team: number, orders: number[], maxSeconds: number) {
  const points = candidatePoints(plan);
  const pickup = pickupOf(team);
  const legs: Leg[] = [];
  let leg: Leg = { planned: -1, ridden: 0 };
  let carrying = false;
  let next = 0;
  let t = 0;
  while (t < maxSeconds && next < orders.length) {
    roadSpeedsEverySecond(fleet, t);
    const before = { x: bike.x, y: bike.y };
    bike.step(bot.tick({ pose: bike, carrying, delivery: carrying ? orders[next] : null }, DT));
    t += DT;
    leg.ridden += Math.hypot(bike.x - before.x, bike.y - before.y);
    if (leg.planned < 0 && bot.currentPath) leg.planned = bot.currentPath.length;
    const done = carrying
      ? Math.hypot(bike.x - points.get(orders[next])!.x, bike.y - points.get(orders[next])!.y) <= DELIVERY_RADIUS_M
        && Math.abs(bike.speed) < STOP_SPEED_MPS
      : Math.hypot(bike.x - pickup.at.x, bike.y - pickup.at.y) <= pickup.radius;
    if (!done) continue;
    if (carrying) next++;
    carrying = !carrying;
    legs.push(leg);
    leg = { planned: -1, ridden: 0 };
  }
  return { legs, deliveries: next, seconds: t, fallen: bike.fallen };
}

describe('bot drivers on the M3-1 motorcycle', () => {
  it('waits at its store without rolling out of the pickup area', () => {
    const fleet = new BotFleet(plan);
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 1 });
    const bike = atStore(0);
    const { at, radius } = pickupOf(0);
    let farthest = 0;
    // No package yet (M1 has no free delivery point): the bot stands and waits.
    for (let i = 0; i < 10 * 30; i++) {
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null }, DT));
      farthest = Math.max(farthest, Math.hypot(bike.x - at.x, bike.y - at.y));
    }
    expect(farthest).toBeLessThan(radius);
    expect(Math.abs(bike.speed)).toBeLessThan(STOP_SPEED_MPS);
  });

  it('rides every leg about as long as the route it planned, also with new road speeds every second', () => {
    for (const team of [0, 1, 2, 3]) {
      const fleet = new BotFleet(plan);
      const bot = fleet.addBot(team, team, { skill: 0.5, seed: 3 });
      const orders = [5, 22, 37, 51].map((i) => (i + team * 7) % plan.delivery_candidates.length);
      const r = rideWithM1(fleet, bot, atStore(team), team, orders, 900);
      expect(r.fallen).toBe(false);
      expect(r.deliveries).toBe(orders.length);
      // The first leg is the pickup in the store, where the bot already stands.
      for (const leg of r.legs.slice(1)) {
        expect(leg.ridden).toBeLessThan(leg.planned * 1.15 + 25);
      }
    }
  });

  it('turns into the pickup area from the road it is on, not round the next corner', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    for (const team of [0, 1, 2, 3]) {
      const bot = fleet.addBot(team, team, { skill: 0.5, seed: 2 });
      const { at } = pickupOf(team);
      // The road along the store where the turn off is far enough from the intersection.
      const [road] = fleet.approach(at, 60).sort((a, b) => b.s - a.s);
      const f = fleet.frames[road.edgeId];
      const start = lanePoint(graph, f, 1, 5);
      bot.tick({ pose: { ...start, heading: Math.atan2(f.dir.y, f.dir.x), speed: 8, fallen: false }, carrying: false, delivery: null }, DT);
      expect(bot.routeEdges).toEqual([road.edgeId]);
    }
  });

  it('rides round a motorcycle that stands in its lane', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 4 });
    // On a long straight road, far from any store, with a delivery further down the road.
    const [road] = fleet.approach(pickupOf(0).at, 60).sort((a, b) => b.s - a.s);
    const f = fleet.frames[road.edgeId];
    const start = lanePoint(graph, f, 1, 5);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    const standing = lanePoint(graph, f, 1, 30);
    const neighbours: BotNeighbour[] = [{ x: standing.x, y: standing.y, speed: 0 }];
    const along = () => (bike.x - f.start.x) * f.dir.x + (bike.y - f.start.y) * f.dir.y;
    let closest = Infinity;
    for (let i = 0; i < 20 * 30 && along() < 40; i++) {
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null, neighbours }, DT));
      closest = Math.min(closest, Math.hypot(bike.x - standing.x, bike.y - standing.y));
    }
    expect(along()).toBeGreaterThanOrEqual(40);
    // Two motorcycles side by side, not touching.
    expect(closest).toBeGreaterThan(1);
    expect(bike.fallen).toBe(false);
  });

  it('rides round a car that stands in its lane for long, after waiting behind it', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 4 });
    const [road] = fleet.approach(pickupOf(0).at, 60).sort((a, b) => b.s - a.s);
    const f = fleet.frames[road.edgeId];
    const start = lanePoint(graph, f, 1, 5);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    // An NPC car stands in the bot's lane and does not move off (in the game: it waits for a
    // motorcycle in front of it, and that motorcycle is the bot).
    const car = lanePoint(graph, f, 1, 30);
    const neighbours: BotNeighbour[] = [{ x: car.x, y: car.y, speed: 0, length: 4.5 }];
    const along = () => (bike.x - f.start.x) * f.dir.x + (bike.y - f.start.y) * f.dir.y;
    const side = () => Math.abs((bike.x - car.x) * -f.dir.y + (bike.y - car.y) * f.dir.x);
    let standing = 0;
    let closestSide = Infinity;
    for (let i = 0; i < 30 * 30 && along() < 45; i++) {
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null, neighbours }, DT));
      if (Math.abs(bike.speed) < 0.5 && along() > 10) standing += DT;
      if (Math.abs(along() - 30) < 2.25 + 1.1) closestSide = Math.min(closestSide, side());
    }
    expect(along()).toBeGreaterThanOrEqual(45);
    // It waited behind the car first (the car may be in a queue), but not for long.
    expect(standing).toBeGreaterThan(2);
    expect(standing).toBeLessThan(10);
    // Beside the car, not through it: half a car (0.9 m) and half a motorcycle (0.4 m).
    expect(closestSide).toBeGreaterThan(1.3);
    expect(bike.fallen).toBe(false);
  });

  it('rides round an accident that blocks its lane', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 5 });
    const [road] = fleet.approach(pickupOf(0).at, 60).sort((a, b) => b.s - a.s);
    const f = fleet.frames[road.edgeId];
    const start = lanePoint(graph, f, 1, 5);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    // M1-4 puts an accident in the bot's lane, 30 m in front.
    bike.obstacles = [{ id: 1, type: 'accident', roadId: graph.edges[road.edgeId].roadId, edgeId: road.edgeId, lane: 1, s: 35 }];
    fleet.update(bike.obstacles);
    const along = () => (bike.x - f.start.x) * f.dir.x + (bike.y - f.start.y) * f.dir.y;
    for (let i = 0; i < 20 * 30 && along() < 45; i++) {
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null }, DT));
    }
    expect(along()).toBeGreaterThanOrEqual(45);
    expect(bike.fallen).toBe(false);
  });

  it('turns round before road work that closes the road to its store, and goes round the block', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 8 });
    // The road where the bot turns off into its store, and road work across it before the turn off.
    const pickup = pickupOf(0);
    const [road] = fleet.approach(pickup.at, 60).sort((a, b) => b.s - a.s);
    const f = fleet.frames[road.edgeId];
    const barrierS = road.s - 25;
    expect(barrierS).toBeGreaterThan(30);
    const start = lanePoint(graph, f, 1, 5);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    bike.obstacles = [{ id: 1, type: 'roadWork', roadId: graph.edges[road.edgeId].roadId, edgeId: road.edgeId, s: barrierS }];
    fleet.update(bike.obstacles);
    const along = () => (bike.x - f.start.x) * f.dir.x + (bike.y - f.start.y) * f.dir.y;
    const side = () => Math.abs((bike.x - f.start.x) * -f.dir.y + (bike.y - f.start.y) * f.dir.x);
    let closest = Infinity;
    let arrived = false;
    for (let i = 0; i < 60 * 30 && !arrived; i++) {
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null }, DT));
      // On this road (not on the next one beside it), in front of the barrier.
      if (side() < 10 && along() < barrierS) closest = Math.min(closest, barrierS - along());
      arrived = Math.hypot(bike.x - pickup.at.x, bike.y - pickup.at.y) < pickup.radius;
    }
    expect(bike.fallen).toBe(false);
    // Never at the barrier: half of it (0.5 m) and the front of the motorcycle (1.1 m).
    expect(closest).toBeGreaterThan(1.6);
    // It came to the store the other way.
    expect(arrived).toBe(true);
  });

  it('does not wait for a long car that stands beside it', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 6 });
    const [road] = fleet.approach(pickupOf(0).at, 60).sort((a, b) => b.s - a.s);
    const f = fleet.frames[road.edgeId];
    const start = lanePoint(graph, f, 1, 10);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    // A car stands beside the bot, its centre half a metre ahead and 3.3 m to the left (seen in
    // an intersection: turning into the same road, waiting for the bot). It is not in front.
    const left = { x: -f.dir.y, y: f.dir.x };
    const beside = { x: start.x + f.dir.x * 0.5 + left.x * 3.3, y: start.y + f.dir.y * 0.5 + left.y * 3.3 };
    const neighbours: BotNeighbour[] = [{ x: beside.x, y: beside.y, speed: 0, length: 4.5 }];
    for (let i = 0; i < 3 * 30; i++) {
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null, neighbours }, DT));
    }
    expect(bike.speed).toBeGreaterThan(3);
  });

  it('rides past the nose of a car that drove up across its way and stands, waiting for it', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 7 });
    const [road] = fleet.approach(pickupOf(0).at, 60).sort((a, b) => b.s - a.s);
    const f = fleet.frames[road.edgeId];
    const start = lanePoint(graph, f, 1, 5);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    // A car comes from the left, across the road, and stops with its nose 1.1 m from the middle
    // of the bot's lane (as in an intersection, where it then waits for the bot in front of it).
    // Seen as round (it is 4.5 m long), it would fill both lanes for the bot.
    const lane = lanePoint(graph, f, 1, 30);
    const left = { x: -f.dir.y, y: f.dir.x };
    const carAt = (side: number) => ({ x: lane.x + left.x * side, y: lane.y + left.y * side });
    const along = () => (bike.x - f.start.x) * f.dir.x + (bike.y - f.start.y) * f.dir.y;
    let standing = 0;
    let closest = Infinity;
    for (let i = 0; i < 20 * 30 && along() < 45; i++) {
      const t = i * DT;
      const side = Math.max(3.35, 8.35 - 5 * t);
      const car = carAt(side);
      const neighbours: BotNeighbour[] = [{ ...car, speed: side > 3.35 ? 5 : 0, length: 4.5 }];
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null, neighbours }, DT));
      if (Math.abs(bike.speed) < 0.5 && along() > 10) standing += DT;
      // Distance from the middle of the motorcycle to the body of the car (1.8 m wide).
      const a = Math.abs((bike.x - car.x) * left.x + (bike.y - car.y) * left.y) - 2.25;
      const b = Math.abs((bike.x - car.x) * f.dir.x + (bike.y - car.y) * f.dir.y) - 0.9;
      closest = Math.min(closest, Math.hypot(Math.max(0, a), Math.max(0, b)));
    }
    expect(along()).toBeGreaterThanOrEqual(45);
    expect(standing).toBeLessThan(0.5);
    // Not touching the car: the radius of the motorcycle in the physics is 0.6 m.
    expect(closest).toBeGreaterThan(0.6);
    expect(bike.fallen).toBe(false);
  });

  it('backs up from a car it stands right against, then rides round it', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 4 });
    const [road] = fleet.approach(pickupOf(0).at, 60).sort((a, b) => b.s - a.s);
    const f = fleet.frames[road.edgeId];
    const start = lanePoint(graph, f, 1, 20);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    // As up after a fall: a car stands in the lane, its back 1.3 m in front of the motorcycle's middle.
    const car = lanePoint(graph, f, 1, 20 + 1.3 + 2.25);
    const neighbours: BotNeighbour[] = [{ x: car.x, y: car.y, speed: 0, length: 4.5 }];
    const along = () => (bike.x - f.start.x) * f.dir.x + (bike.y - f.start.y) * f.dir.y;
    let backTo = Infinity;
    for (let i = 0; i < 30 * 30 && along() < 35; i++) {
      bike.step(bot.tick({ pose: bike, carrying: false, delivery: null, neighbours }, DT));
      if (i < 4 * 30) backTo = Math.min(backTo, along());
    }
    // It backed up before it starts to ride round (after 4 s behind a car).
    expect(backTo).toBeLessThan(20 - 0.5);
    expect(along()).toBeGreaterThanOrEqual(35);
    expect(bike.fallen).toBe(false);
  });

  it('delivers to a point behind road work: along the other side of the road, then across', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const points = candidatePoints(plan);
    const edgeOfRoad = graph.laneWidth * graph.roads[0].lanesPerDirection + 1;
    // A delivery point far enough along its road for road work before it.
    const [id, road] = [...points]
      .map(([id, p]) => [id, fleet.approach(p, edgeOfRoad)[0]] as const)
      .find(([, r]) => r !== undefined && r.s > 40 && r.s < fleet.frames[r.edgeId].length - 25)!;
    const point = points.get(id)!;
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 9 });
    const bike = atStore(0);
    // Road work across the road, 20 m before the point on the side that has it on the right.
    bike.obstacles = [{ id: 1, type: 'roadWork', roadId: graph.edges[road.edgeId].roadId, edgeId: road.edgeId, s: road.s - 20 }];
    fleet.update(bike.obstacles);
    let delivered = false;
    for (let i = 0; i < 150 * 30 && !delivered && !bike.fallen; i++) {
      bike.step(bot.tick({ pose: bike, carrying: true, delivery: id }, DT));
      delivered = Math.hypot(bike.x - point.x, bike.y - point.y) <= DELIVERY_RADIUS_M && Math.abs(bike.speed) < STOP_SPEED_MPS;
    }
    expect(bike.fallen).toBe(false);
    expect(delivered).toBe(true);
    // It came along the other side of the road, from the other end.
    expect(bot.routeEdges[bot.routeEdges.length - 1]).toBe(graph.edges[road.edgeId].reverseId);
  });

  it('delivers to a point right at road work across its road (an earthquake closes roads in their middle, where the points are)', () => {
    const graph = new BotFleet(plan).planner.graph;
    const points = candidatePoints(plan);
    const edgeOfRoad = graph.laneWidth * graph.roads[0].lanesPerDirection + 1;
    // The barrier at the point, a little before it and a little after it.
    for (const offset of [0, -0.3, -1.2, 0.5, 1.2]) {
      const fleet = new BotFleet(plan);
      const [id, road] = [...points]
        .map(([id, p]) => [id, fleet.approach(p, edgeOfRoad)[0]] as const)
        .find(([, r]) => r !== undefined && r.s > 40 && r.s < fleet.frames[r.edgeId].length - 25)!;
      const point = points.get(id)!;
      const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 10 });
      const bike = atStore(0);
      const barrierS = road.s + offset;
      bike.obstacles = [{ id: 1, type: 'roadWork', roadId: graph.edges[road.edgeId].roadId, edgeId: road.edgeId, s: barrierS }];
      fleet.update(bike.obstacles);
      const f = fleet.frames[road.edgeId];
      const barrier = { x: f.start.x + f.dir.x * barrierS, y: f.start.y + f.dir.y * barrierS };
      let delivered = false;
      let closest = Infinity;
      for (let i = 0; i < 150 * 30 && !delivered && !bike.fallen; i++) {
        bike.step(bot.tick({ pose: bike, carrying: true, delivery: id }, DT));
        delivered = Math.hypot(bike.x - point.x, bike.y - point.y) <= DELIVERY_RADIUS_M && Math.abs(bike.speed) < STOP_SPEED_MPS;
        // Along the road to the barrier, on the bot's side of the road.
        const along = (bike.x - barrier.x) * f.dir.x + (bike.y - barrier.y) * f.dir.y;
        const side = (bike.x - barrier.x) * f.right.x + (bike.y - barrier.y) * f.right.y;
        if (side > 0 && side < edgeOfRoad && along < 0) closest = Math.min(closest, -along);
      }
      expect(bike.fallen, `barrier ${offset} m from the point`).toBe(false);
      expect(delivered, `barrier ${offset} m from the point`).toBe(true);
      // Not into it: half of it (0.5 m) and the front of the motorcycle (about 1 m).
      expect(closest, `barrier ${offset} m from the point`).toBeGreaterThan(1.6);
    }
  });

  it('turns away from road work right in front of it, also from the outer lane where the turn is not a full U-turn', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    // A long road away from the stores; road work across it in the middle.
    const e = graph.edges.find((x) => fleet.frames[x.id].length > 80 && x.id > 20)!;
    const f = fleet.frames[e.id];
    const barrierS = f.length / 2;
    const back = fleet.frames[e.reverseId];
    const obstacles: Obstacle[] = [{ id: 1, type: 'roadWork', roadId: e.roadId, edgeId: e.id, s: barrierS }];
    fleet.update(obstacles);
    for (const [lane, room] of [[1, 2.6], [0, 2.6], [1, 3.5]] as const) {
      const bot = fleet.addBot(lane * 10 + room, 0, { skill: 0.5, seed: 12 });
      // Up after a fall on the other side of the road, nose 1.5 m from the barrier.
      const at = lanePoint(graph, back, lane, back.length - barrierS - room);
      const bike = new CityBike({ ...at, heading: Math.atan2(back.dir.y, back.dir.x) });
      bike.obstacles = obstacles;
      let away = 0;
      for (let i = 0; i < 12 * 30 && !bike.fallen; i++) {
        bike.step(bot.tick({ pose: bike, carrying: false, delivery: null }, DT));
        away = Math.max(away, Math.hypot(bike.x - at.x, bike.y - at.y));
      }
      expect(bike.fallen).toBe(false);
      expect(away).toBeGreaterThan(15);
    }
  });

  it('delivers after a fall pushed it off its lane, too far from the point for M1', () => {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const points = candidatePoints(plan);
    const edgeOfRoad = graph.laneWidth * graph.roads[0].lanesPerDirection + 1;
    const [id, road] = [...points]
      .map(([id, p]) => [id, fleet.approach(p, edgeOfRoad)[0]] as const)
      .find(([, r]) => r !== undefined && r.s > 40 && r.s < fleet.frames[r.edgeId].length - 25)!;
    const point = points.get(id)!;
    const f = fleet.frames[road.edgeId];
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 11 });
    const start = lanePoint(graph, f, 1, road.s - 30);
    const bike = new CityBike({ ...start, heading: Math.atan2(f.dir.y, f.dir.x) });
    const moto = bike.world.bikes.get(0)!;
    let pushed = false;
    let delivered = false;
    for (let i = 0; i < 120 * 30 && !delivered && !bike.fallen; i++) {
      bike.step(bot.tick({ pose: bike, carrying: true, delivery: id }, DT));
      const along = (bike.x - f.start.x) * f.dir.x + (bike.y - f.start.y) * f.dir.y;
      if (!pushed && along > road.s - 6) {
        // As after a fall: standing 1.6 m before the end of its route and 2.4 m off its lane,
        // away from the point. The end is 2.9 m away (arrived), the point 4.4 m (M1 says no).
        pushed = true;
        const at = lanePoint(graph, f, 1, road.s - 1.6);
        moto.x = at.x - f.right.x * 2.4;
        moto.y = at.y - f.right.y * 2.4;
        moto.speed = 0;
        expect(Math.hypot(moto.x - point.x, moto.y - point.y)).toBeGreaterThan(DELIVERY_RADIUS_M);
      }
      delivered = Math.hypot(bike.x - point.x, bike.y - point.y) <= DELIVERY_RADIUS_M && Math.abs(bike.speed) < STOP_SPEED_MPS;
    }
    expect(pushed).toBe(true);
    expect(bike.fallen).toBe(false);
    expect(delivered).toBe(true);
  });

  /** A delivery point far enough along its road, the edge it is on the right of, and the bot 5 m into that edge. */
  function towardsPoint(skill: number, seed: number) {
    const fleet = new BotFleet(plan);
    const graph = fleet.planner.graph;
    const points = candidatePoints(plan);
    const [id, road] = [...points]
      .map(([id, p]) => [id, fleet.approach(p, graph.laneWidth * graph.roads[0].lanesPerDirection + 1)[0]] as const)
      .find(([, r]) => r !== undefined && r.s > 40 && r.s < fleet.frames[r.edgeId].length - 25)!;
    const f = fleet.frames[road.edgeId];
    const bike = new CityBike({ ...lanePoint(graph, f, 1, 5), heading: Math.atan2(f.dir.y, f.dir.x) });
    const bot = fleet.addBot(0, 0, { skill, seed });
    return { fleet, bot, bike, id, point: points.get(id)!, s: road.s, on: { roadId: graph.edges[road.edgeId].roadId, edgeId: road.edgeId } };
  }

  /** Rides until M1 takes the package; how hard it hit something solid on the way (m/s). */
  function deliverPast(r: ReturnType<typeof towardsPoint>, obstacles: Obstacle[], maxSeconds: number, from = 0) {
    let hit = 0;
    let delivered = false;
    for (let i = 0; i < maxSeconds * 30 && !delivered; i++) {
      if (i === Math.round(from * 30)) {
        r.bike.obstacles = obstacles;
        r.fleet.update(obstacles);
      }
      const events = r.bike.step(r.bot.tick({ pose: r.bike, carrying: true, delivery: r.id }, DT));
      for (const e of events) if (e.kind === 'collision') hit = Math.max(hit, e.impactSpeed);
      delivered = Math.hypot(r.bike.x - r.point.x, r.bike.y - r.point.y) <= DELIVERY_RADIUS_M && Math.abs(r.bike.speed) < STOP_SPEED_MPS;
    }
    return { hit, delivered, fallen: r.bike.fallen };
  }

  it('does not ride into road work that the admin drew long, and delivers right in front of it', () => {
    // [length, middle of it from the point]: over the point (nobody can deliver there), and from 1.5 m behind it on.
    for (const [length, offset, reachable] of [[12, 0, false], [30, 0, false], [60, 0, false], [4, 0, true], [30, 16.5, true]] as const) {
      const r = towardsPoint(0.5, 3);
      const out = deliverPast(r, [{ id: 1, type: 'roadWork', ...r.on, s: r.s + offset, length }], 30);
      expect(out, `${length} m of road work, middle ${offset} m from the point`).toEqual({ hit: 0, delivered: reachable, fallen: false });
    }
  });

  it('rides round a long accident (a row of crashed cars) without touching it', () => {
    const r = towardsPoint(0.5, 3);
    // The row ends 8 m before the point.
    const out = deliverPast(r, [{ id: 1, type: 'accident', ...r.on, lane: 1, s: r.s - 20, length: 24 }], 40);
    expect(out).toEqual({ hit: 0, delivered: true, fallen: false });
  });

  it('stops in front of an accident at its delivery point instead of leaning on it', () => {
    for (const offset of [0, 1]) {
      // Known from the start, and coming down when the bot is already close.
      for (const from of [0, 2]) {
        const r = towardsPoint(0.5, 3);
        const out = deliverPast(r, [{ id: 1, type: 'accident', ...r.on, lane: 1, s: r.s + offset }], 30, from);
        expect(out, `accident ${offset} m from the point, after ${from} s`).toEqual({ hit: 0, delivered: true, fallen: false });
      }
    }
  });

  it('a slow, late rider (skill 0) does not weave across the road: it is slow, but it delivers', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const fleet = new BotFleet(plan);
      const bot = fleet.addBot(0, 0, { skill: 0, seed });
      // About 500 m at 7 m/s. Weaving from side to side, the bot needed more than two and a half minutes.
      const r = rideWithM1(fleet, bot, atStore(0), 0, [17], 110);
      expect(r.fallen, `seed ${seed}`).toBe(false);
      expect(r.deliveries, `seed ${seed}`).toBe(1);
    }
  });
});
