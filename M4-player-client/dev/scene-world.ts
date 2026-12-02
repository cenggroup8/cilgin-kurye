import { fromContractHeading, fromContractPoint } from "../src/physics-model/common/coords.ts";
import {
  CITY_STAGES, addBike, cityWorld, stepPhysics, worldCars, worldObstacles, worldQuake,
  type BikeControl, type ContractQuake, type WorldPlan,
} from "../src/physics-model/physics/index.ts";
import type { ContractObstacle } from "../src/physics-model/traffic/npc/contract.ts";
import { TICK_S } from "../src/predict/bike-predictor.ts";
import type { CityPlan } from "../src/scene/types.ts";

const ROAD_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];

export class SceneWorld {
  readonly dt = TICK_S;
  readonly physics;
  readonly player;
  tick = 0;
  private readonly grid;
  private obstacles: ReturnType<typeof worldObstacles> = [];
  private quake: ReturnType<typeof worldQuake> = null;

  constructor(plan: WorldPlan & CityPlan, player: number, spawn: { x: number; z: number; heading: number }) {
    this.physics = cityWorld(plan);
    this.player = player;
    this.grid = plan.grid;
    addBike(this.physics, player, {
      ...fromContractPoint(spawn.x, spawn.z), heading: fromContractHeading(spawn.heading),
    });
  }

  setScene(obstacles: readonly ContractObstacle[], quake: ContractQuake | null): void {
    this.obstacles = worldObstacles(this.physics, obstacles);
    this.quake = worldQuake(quake);
  }

  step(input: Omit<BikeControl, "seq">, standUp: boolean) {
    const cars = this.traffic();
    stepPhysics(this.physics, {
      tick: this.tick, dt: this.dt,
      bikes: [{ player: this.player, speedFactor: 1, control: { ...input, seq: this.tick } }],
      obstacles: this.obstacles, npcCars: cars, quake: this.quake, fall: [],
      standUp: standUp ? [this.player] : [],
    }, CITY_STAGES);
    this.tick++;
    return cars;
  }

  /** Scripted laps keep the scene populated without a traffic simulator. */
  private traffic() {
    const { lines, pitch_m: pitch, lane_width_m: laneWidth } = this.grid;
    const blocks = lines - 1;
    const inset = laneWidth / 2;
    const side = pitch - 2 * inset;
    return worldCars(Array.from({ length: 30 }, (_, id) => {
      const block = id % (blocks * blocks);
      const speed = 6 + id % 4;
      const progress = ((17 * id + speed * this.tick * this.dt) / side) % 4;
      const leg = Math.floor(progress);
      const t = progress - leg;
      const [ax, az] = ROAD_CORNERS[leg];
      const [bx, bz] = ROAD_CORNERS[leg + 1];
      return {
        id,
        x: (block % blocks) * pitch + inset + side * (ax + (bx - ax) * t),
        z: Math.floor(block / blocks) * pitch + inset + side * (az + (bz - az) * t),
        heading: (90 + 90 * leg) % 360,
        speed,
        length: 4.5,
        width: 1.8,
      };
    }));
  }
}
