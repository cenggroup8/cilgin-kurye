/**
 * Bots on the M3-1 motorcycle (I5, #160). The other bot tests use a small kinematic bike;
 * these ride the real one in the city world, as in the game: it rolls back when the brake is
 * held at a standstill, turns tight only when slow, and the route planner gets new road speeds
 * every second.
 */
import { describe, expect, it } from 'vitest';
import { fromContractPoint } from '../../../src/common/coords.js';
import { CITY_STAGES, addBike, cityWorld, stepPhysics, type PhysicsWorld } from '../../../src/physics/index.js';
import { BotFleet, type BotControl, type BotDriver, type BotNeighbour, type BotPose } from '../../../src/traffic/bots/index.js';
import { lanePoint } from '../../../src/traffic/graph/laneGeometry.js';
import { CITY_PLAN as plan } from '../../fakes/cityPlan.js';
import { candidatePoints, DELIVERY_RADIUS_M, STOP_SPEED_MPS } from './m1Rules.js';

const DT = 1 / 30;

/** One motorcycle of M3-1 alone in the city world. */
class CityBike implements BotPose {
  readonly world: PhysicsWorld = cityWorld(plan);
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

  step(control: BotControl): void {
    stepPhysics(this.world, {
      tick: this.tickNo++, dt: DT, bikes: [{ player: 0, speedFactor: 1, control }],
      obstacles: [], npcCars: [], quake: null, fall: [], standUp: [],
    }, CITY_STAGES);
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
});
