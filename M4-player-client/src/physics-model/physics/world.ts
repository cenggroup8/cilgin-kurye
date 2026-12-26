import { DEFAULT_BIKE_TUNING, type BikeTuning } from './bike/tuning.ts';
import { DEFAULT_PHYSICS_PARAMS } from './params.ts';
import type { BikeState, PhysicsInput, PhysicsParams, Surface } from './types.ts';
import type { Polygon } from './collide/shapes.ts';
import type { RoadGraph } from '../traffic/graph/types.ts';

/**
 * What of the tick the ground can depend on: the obstacle list and the earthquake area (TAHMİN: M3-2 step 5).
 * The stages give `ctx.input`, so the ground of the server and of the phone use the same numbers.
 */
export type SurfaceScene = Pick<PhysicsInput, 'obstacles' | 'quake'>;

/**
 * Gives the ground at a point. The colliders (M3-2) replace the default (`colliderSurface`).
 * A provider that only takes (x, y, params) still works: the scene is an extra, optional argument.
 */
export type SurfaceProvider = (x: number, y: number, params: PhysicsParams, scene?: SurfaceScene) => Surface;

/** A normal road everywhere: normal grip, no speed cap. */
export const normalRoad: SurfaceProvider = (_x, _y, params) => ({ grip: params.grip, speedCap: null });

/** The rectangle of the city in M3 coordinates (x east, y north), metres. */
export interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** The depot of a team: its own riders pass, for all others it is as solid as a building. */
export interface Depot {
  team: number;
  /** Footprint in M3 coordinates. */
  polygon: Polygon;
}

/** Everything the physics part keeps between two ticks. */
export interface PhysicsWorld {
  params: PhysicsParams;
  tuning: BikeTuning;
  surfaceAt: SurfaceProvider;
  /** Motorcycles by player number. */
  bikes: Map<number, BikeState>;
  /** Building footprints in M3 coordinates (from the city plan). Empty until the plan is loaded. */
  buildings: Polygon[];
  /** The depots in the city corners (from the city plan). */
  depots: Depot[];
  /** Team of each player. A motorcycle without a team passes every depot. */
  teams: Map<number, number>;
  /** The city rectangle. The outer wall stands OUTER_WALL_MARGIN_M outside it. Null: no outer wall. */
  bounds: WorldBounds | null;
  /**
   * Seconds that each motorcycle has stood still with the brake held (player number -> seconds).
   * The reverse starts after `tuning.reverseWaitS`. It is kept here and not in BikeState, so it
   * is not in the output of the physics step and not in what the phone gets from the server.
   */
  stoppedS: Map<number, number>;
  /**
   * The road graph of the city. The colliders need it to find where an obstacle (road work,
   * accident) stands. Null: obstacles are not solid (nothing is thrown).
   */
  graph: RoadGraph | null;
}

export function createWorld(
  params: Partial<PhysicsParams> = {},
  tuning: Partial<BikeTuning> = {},
): PhysicsWorld {
  return {
    params: { ...DEFAULT_PHYSICS_PARAMS, ...params },
    tuning: { ...DEFAULT_BIKE_TUNING, ...tuning },
    surfaceAt: normalRoad,
    bikes: new Map(),
    buildings: [],
    depots: [],
    teams: new Map(),
    bounds: null,
    stoppedS: new Map(),
    graph: null,
  };
}

/** Puts a standing motorcycle on the map, for example at the team store. */
export function addBike(
  world: PhysicsWorld,
  id: number,
  pose: { x: number; y: number; heading: number },
  team?: number,
): BikeState {
  const bike: BikeState = {
    id,
    x: pose.x,
    y: pose.y,
    heading: pose.heading,
    speed: 0,
    slip: 0,
    lean: 0,
    sliding: false,
    fallen: false,
    lastSeq: -1,
  };
  world.bikes.set(id, bike);
  if (team === undefined) world.teams.delete(id);
  else world.teams.set(id, team);
  world.stoppedS.set(id, 0);
  return bike;
}

export function removeBike(world: PhysicsWorld, id: number): void {
  world.bikes.delete(id);
  world.teams.delete(id);
  world.stoppedS.delete(id);
}
