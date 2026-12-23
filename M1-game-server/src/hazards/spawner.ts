// Random obstacles (M1-4, plan #23).
//
// Once for every tick of the running game, and once for each of the four types in the fixed
// order of `OBSTACLE_TYPES`, one random number decides if an obstacle of this type appears
// in this tick: the chance is `obstacles.<type>.rate_per_min` / (60 × ticks per second).
// Then the place is chosen with more random numbers: segment, lane and position.
// An obstacle never appears closer than `SAFE_M` to a player who rides (so nobody falls without
// a chance to react), and never on a segment and lane where an obstacle of the same type
// is already. If no good place is found in `SPAWN_TRIES` tries, nothing appears in this tick.
// The length of its stay is `obstacles.<type>.duration_s`, which `ObstacleList.add` reads.
//
// The random numbers come from the seeded generator of M1-1, so the same seed gives the same
// obstacles. The caller calls `tick` only while the game clock runs: a pause stops it.

import {
  OBSTACLE_TYPES,
  SAFE_M,
  SPAWN_POS_MAX,
  SPAWN_POS_MIN,
  SPAWN_TRIES,
  TICKS_PER_SECOND,
  LANE_MAX,
  rateParam,
} from "./estimates.js";
import type { Obstacle, ParamSource, Rng } from "./estimates.js";
import type { ObstacleList } from "./obstacles.js";
import { wholeRoad, type Point2, type Roads } from "./roads.js";

export interface SpawnerDeps {
  params: ParamSource;
  roads: Roads;
  obstacles: Pick<ObstacleList, "add" | "items">;
  /** The places of the players who ride now (not fallen). */
  riders: () => readonly Point2[];
}

export class Spawner {
  private readonly deps: SpawnerDeps;

  constructor(deps: SpawnerDeps) {
    this.deps = deps;
  }

  /** Step 6 of the tick. Returns the obstacles that were added in this tick, in order. */
  tick(rng: Rng): Obstacle[] {
    const { params, roads, obstacles } = this.deps;
    const ids = roads.ids;
    const added: Obstacle[] = [];
    for (const type of OBSTACLE_TYPES) {
      // One draw for every type in every tick, so the order of the numbers never changes.
      const draw = rng.next();
      const chance = params.get(rateParam(type)) / (60 * TICKS_PER_SECOND);
      if (ids.length === 0 || !(draw < chance)) continue;
      for (let attempt = 0; attempt < SPAWN_TRIES; attempt++) {
        const segment = ids[Math.min(ids.length - 1, Math.floor(rng.next() * ids.length))]!;
        const lane = wholeRoad(type) ? 0 : 1 + Math.min(LANE_MAX - 1, Math.floor(rng.next() * LANE_MAX));
        const pos = SPAWN_POS_MIN + (SPAWN_POS_MAX - SPAWN_POS_MIN) * rng.next();
        if (this.taken(type, segment, lane) || !this.safe(segment, pos)) continue;
        const r = obstacles.add({ type, segment, lane, pos, source: "random" });
        if (r.ok) {
          const item = obstacles.items.find((o) => o.id === r.id);
          if (item) added.push(item);
        }
        break;
      }
    }
    return added;
  }

  /** An obstacle of the same type is already on this segment and lane. */
  private taken(type: string, segment: number, lane: number): boolean {
    return this.deps.obstacles.items.some((o) => o.type === type && o.segment === segment && o.lane === lane);
  }

  /** No rider is closer than `SAFE_M` to this place. */
  private safe(segment: number, pos: number): boolean {
    const place = this.deps.roads.pointAt(segment, pos);
    if (!place) return false;
    return this.deps.riders().every((p) => Math.hypot(p.x - place.x, p.z - place.z) >= SAFE_M);
  }
}
