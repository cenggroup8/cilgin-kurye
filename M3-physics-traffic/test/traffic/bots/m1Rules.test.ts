import { describe, expect, it } from 'vitest';
import { BotFleet } from '../../../src/traffic/bots/index.js';
import { fromContractPoint } from '../../../src/common/coords.js';
import { NpcTraffic } from '../../../src/traffic/npc/index.js';
import { SimBike } from './helpers.js';
import { contractPlan, runWithM1 } from './m1Rules.js';

// Bots with the real city plan and M1's pickup and delivery rules (see m1Rules.ts).
const plan = contractPlan();

function storeBike(team: number): SimBike {
  const n = plan.nodes[plan.stores[team].node];
  const p = fromContractPoint(n.x, n.z);
  return new SimBike(p.x, p.y, team % 2 ? Math.PI : 0);
}

describe('bot drivers with M1 rules and contracts/city_plan.json', () => {
  it('every team picks up in its store pickup area and finishes four deliveries', () => {
    for (const team of [0, 1, 2, 3]) {
      const fleet = new BotFleet(plan);
      const bot = fleet.addBot(team, team, { skill: 0.5, seed: 3 });
      const orders = [5, 22, 37, 51].map((i) => (i + team * 7) % plan.delivery_candidates.length);
      const r = runWithM1(plan, bot, storeBike(team), team, orders, { maxSeconds: 900 });
      expect(r.pickups).toBe(4);
      expect(r.deliveries).toBe(4);
    }
  });

  it('stops within the delivery radius at every delivery point, on its side of the road', () => {
    for (const skill of [0.5, 1]) {
      const missed: number[] = [];
      for (const c of plan.delivery_candidates) {
        const fleet = new BotFleet(plan);
        const bot = fleet.addBot(0, 0, { skill, seed: 3 });
        const r = runWithM1(plan, bot, storeBike(0), 0, [c.id], { maxSeconds: 300 });
        if (r.deliveries !== 1) missed.push(c.id);
      }
      expect(missed).toEqual([]);
    }
  });

  it('finishes its deliveries in NPC traffic with M1 rules', () => {
    const fleet = new BotFleet(plan);
    const bot = fleet.addBot(0, 0, { skill: 0.5, seed: 3 });
    const bike = storeBike(0);
    const traffic = new NpcTraffic(fleet.planner.graph, { seed: 2, params: { carCount: 60 } });
    const r = runWithM1(plan, bot, bike, 0, [7, 20, 33, 46], {
      maxSeconds: 900,
      neighbours: () => traffic.step({
        dt: 1 / 30,
        players: [{ id: 0, x: bike.x, y: bike.y, heading: bike.heading, speed: bike.speed, fallen: false }],
        obstacles: [],
        carHits: [],
      }).cars.filter((c) => c.state !== 'offroad').map((c) => ({ x: c.x, y: c.y, speed: c.speed, length: c.length })),
    });
    expect(r.deliveries).toBe(4);
  });
});
