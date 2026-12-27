export interface CityPlan {
  world: { size_m: number };
  grid: { lines: number; pitch_m: number; lanes_per_direction: number; lane_width_m: number };
  nodes: readonly { id: number; x: number; z: number }[];
  segments: readonly { id: number; a: number; b: number }[];
  stores: readonly {
    team: number;
    color: string;
    pickup: { x: number; z: number; radius_m: number };
    depot?: { footprint: readonly (readonly number[])[]; height_m: number };
  }[];
  buildings: readonly { id: number; block?: string; kind?: string; footprint: readonly (readonly number[])[]; height_m: number }[];
}

export interface ScenePlayer {
  id: number;
  team: number;
  tone: number;
  x: number;
  z: number;
  heading: number;
  lean: number;
  speed: number;
  /** Side speed, m/s, positive to the rider's left; missing when the server does not send it. */
  slip?: number;
  sliding: boolean;
  fallen: boolean;
}

export interface SceneCar {
  id: number;
  x: number;
  z: number;
  heading: number;
  length: number;
  width: number;
  offroad: boolean;
  /** m/s, to draw the car where it is now and not where it was (see `advance` in snapshots.ts). Missing: 0. */
  speed?: number;
}

export type ObstacleType = "heavy_traffic" | "road_work" | "accident" | "puddle";

export interface SceneObstacle {
  id: number;
  type: ObstacleType;
  segment: number;
  lane: number;
  pos: number;
  /** Metres along the road when the admin drew the obstacle long (`pos` is then its middle). */
  length?: number;
}

export interface SceneQuake {
  x: number;
  z: number;
  radius: number;
  magnitude: number;
}

/** The order of one player, for the parcel and the customer. */
export interface SceneOrder {
  id: number;
  team: number;
  hasPackage: boolean;
  /** The delivery point, while the player has a package. */
  target: { x: number; z: number } | null;
  /** Ticks that the motorcycle still stands while the package comes into its box. */
  loadTicks: number;
}

export interface SceneState {
  self: number | null;
  players: readonly ScenePlayer[];
  cars: readonly SceneCar[];
  obstacles?: readonly SceneObstacle[];
  quake?: SceneQuake | null;
  orders?: readonly SceneOrder[];
  /** Packages that wait in the depot of each team. */
  waiting?: readonly number[];
}
