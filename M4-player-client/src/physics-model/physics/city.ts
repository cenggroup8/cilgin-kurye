/**
 * The physics world of the city in contracts/city_plan.json: buildings, the outer wall, the road
 * graph (where obstacles stand) and the ground (puddles, accident slow zones, earthquake grip).
 * The server and the phone build it the same way, so a prediction collides like the server.
 */
import { BIKE_STAGES } from './bike/index.ts';
import type { BikeTuning } from './bike/tuning.ts';
import { COLLIDE_STAGES, colliderSurface } from './collide/index.ts';
import { EMPTY_STAGES, type PhysicsStages } from './step.ts';
import type { PhysicsParams, QuakeArea } from './types.ts';
import { createWorld, type PhysicsWorld } from './world.ts';
import { fromContractHeading, fromContractPoint } from '../common/coords.ts';
import type { Obstacle } from '../common/types.ts';
import { graphFromCityPlan, type CityPlan as RoadPlan } from '../traffic/graph/cityPlan.ts';
import { fromContractObstacles, type ContractObstacle } from '../traffic/npc/contract.ts';
import type { NpcCarPose } from '../traffic/npc/types.ts';

/** The fields of the city plan the physics needs. */
export interface WorldPlan extends RoadPlan {
  world: { size_m: number };
  buildings: readonly { footprint: readonly (readonly number[])[] }[];
  stores: readonly { team: number; node: number; depot?: { footprint: readonly (readonly number[])[] } }[];
}

/** All five stages: riding, sliding, walls and obstacles, cars and bikes, falls. */
export const CITY_STAGES: PhysicsStages = { ...EMPTY_STAGES, ...BIKE_STAGES, ...COLLIDE_STAGES };

/** An earthquake as M1 sends it (contracts coordinates). */
export interface ContractQuake {
  centerX: number;
  centerZ: number;
  radius: number;
  magnitude: number;
}

/** An NPC car as a phone sees it (contracts coordinates; speed and state may be missing). */
export interface SeenCar {
  id: number;
  x: number;
  z: number;
  /** Degrees, clockwise from north. */
  heading: number;
  length: number;
  width: number;
  speed?: number;
  offroad?: boolean;
}

/** Puts the buildings, the depots, the outer wall, the road graph and the ground of the plan into a world. */
export function setupCityWorld(world: PhysicsWorld, plan: WorldPlan): PhysicsWorld {
  const size = plan.world.size_m;
  const polygon = (footprint: readonly (readonly number[])[]) => footprint.map(([x, z]) => fromContractPoint(x, z));
  world.buildings = plan.buildings.map((b) => polygon(b.footprint));
  world.depots = plan.stores.flatMap((s) => (s.depot ? [{ team: s.team, polygon: polygon(s.depot.footprint) }] : []));
  world.bounds = { minX: 0, maxX: size, minY: -size, maxY: 0 };
  world.graph = graphFromCityPlan(plan);
  world.surfaceAt = colliderSurface(world);
  return world;
}

/** A new world for the city of the plan. */
export function cityWorld(plan: WorldPlan, params: Partial<PhysicsParams> = {}, tuning: Partial<BikeTuning> = {}): PhysicsWorld {
  return setupCityWorld(createWorld(params, tuning), plan);
}

/** Obstacles in the shape of M1 (segment, lane, pos) for this world. Needs `setupCityWorld` first. */
export function worldObstacles(world: PhysicsWorld, list: readonly ContractObstacle[]): Obstacle[] {
  return world.graph ? fromContractObstacles(list, world.graph) : [];
}

/** The earthquake of M1 as the physics area (y = -z). */
export function worldQuake(quake: ContractQuake | null | undefined): QuakeArea | null {
  if (!quake || !(quake.radius > 0)) return null;
  const p = fromContractPoint(quake.centerX, quake.centerZ);
  return { x: p.x, y: p.y, radius: quake.radius, strength: quake.magnitude };
}

/** NPC cars from a game state as solid cars for the physics. */
export function worldCars(list: readonly SeenCar[]): NpcCarPose[] {
  return list.map((c) => {
    const p = fromContractPoint(c.x, c.z);
    return {
      id: c.id, x: p.x, y: p.y, heading: fromContractHeading(c.heading), speed: c.speed ?? 0,
      edgeId: null, lane: 0, length: c.length, width: c.width, state: c.offroad ? 'offroad' : 'driving',
    };
  });
}
