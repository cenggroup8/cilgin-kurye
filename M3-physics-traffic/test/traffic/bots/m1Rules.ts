/**
 * The pickup and delivery rules of M1, for the bot tests. They follow
 * M1-game-server/src/delivery/deliveries.ts and candidates.ts on main:
 *
 * - A rider without a package gets one while it is inside its store's
 *   `pickup` circle (contracts/city_plan.json `stores[].pickup`).
 * - A delivery point lies at the edge of the road on its `side` (N, S, E, W),
 *   2 lanes from the centre line, at `t` along its segment.
 * - A rider delivers while it is within `game.delivery_radius_m` (4 m to
 *   start with) of the point and slower than 0.5 m/s.
 *
 * Kept in M3 so the M3 tests stay on their own; if M1 changes these rules,
 * change this file too.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Vec2 } from '../../../src/common/types.js';
import { fromContractPoint } from '../../../src/common/coords.js';
import type { BotCityPlan, BotControl, BotDriver, BotNeighbour } from '../../../src/traffic/bots/index.js';
import type { SimBike } from './helpers.js';

export const DELIVERY_RADIUS_M = 4;
export const STOP_SPEED_MPS = 0.5;

/** contracts/city_plan.json of the repository. */
export function contractPlan(): BotCityPlan & { stores: { team: number; node: number; pickup: { x: number; z: number; radius_m: number } }[] } {
  const file = fileURLToPath(new URL('../../../../contracts/city_plan.json', import.meta.url));
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Delivery points in M3 coordinates, as M1's candidatePositions() puts them. */
export function candidatePoints(plan: BotCityPlan): Map<number, Vec2> {
  const edge = plan.grid.lanes_per_direction * plan.grid.lane_width_m;
  const out = new Map<number, Vec2>();
  for (const c of plan.delivery_candidates) {
    const seg = plan.segments[c.segment];
    const a = plan.nodes[seg.a];
    const b = plan.nodes[seg.b];
    let x = a.x + (b.x - a.x) * c.t;
    let z = a.z + (b.z - a.z) * c.t;
    if (c.side === 'N') z -= edge;
    else if (c.side === 'S') z += edge;
    else if (c.side === 'E') x += edge;
    else if (c.side === 'W') x -= edge;
    out.set(c.id, fromContractPoint(x, z));
  }
  return out;
}

export interface M1Result {
  pickups: number;
  deliveries: number;
  seconds: number;
  /** Closest the bike came to its delivery point while it carried the package. */
  closestToPoint: number;
  controls: BotControl[];
}

/** Drives one bot through `orders` with M1's rules. */
export function runWithM1(
  plan: ReturnType<typeof contractPlan>,
  bot: BotDriver,
  bike: SimBike,
  team: number,
  orders: number[],
  opts: { maxSeconds?: number; neighbours?: (t: number) => BotNeighbour[] } = {},
): M1Result {
  const dt = 1 / 30;
  const points = candidatePoints(plan);
  const pickup = plan.stores[team].pickup;
  const pickupAt = fromContractPoint(pickup.x, pickup.z);
  let carrying = false;
  let next = 0;
  let pickups = 0;
  let deliveries = 0;
  let closest = Infinity;
  let t = 0;
  const controls: BotControl[] = [];
  while (t < (opts.maxSeconds ?? 600) && deliveries < orders.length) {
    const delivery = carrying ? orders[next] : null;
    const c = bot.tick({ pose: bike, carrying, delivery, neighbours: opts.neighbours?.(t) }, dt);
    controls.push(c);
    bike.step(c, dt);
    t += dt;
    if (!carrying) {
      if (Math.hypot(bike.x - pickupAt.x, bike.y - pickupAt.y) <= pickup.radius_m) {
        carrying = true;
        pickups++;
      }
    } else {
      const p = points.get(orders[next])!;
      const d = Math.hypot(bike.x - p.x, bike.y - p.y);
      closest = Math.min(closest, d);
      if (d <= DELIVERY_RADIUS_M && bike.speed < STOP_SPEED_MPS) {
        carrying = false;
        deliveries++;
        next++;
      }
    }
  }
  return { pickups, deliveries, seconds: t, closestToPoint: closest, controls };
}
