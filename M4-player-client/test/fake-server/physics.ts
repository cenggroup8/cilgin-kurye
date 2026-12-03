// The replay server shares the phone's movement rules for each mode.
import cityPlan from '../../assets/city_plan.json' with { type: 'json' };
import { fromContractHeading, fromContractPoint, toContractHeading } from '../../src/physics-model/common/coords.ts';
import type { Obstacle } from '../../src/physics-model/common/types.ts';
import {
  CITY_STAGES, addBike, cityWorld, createWorld, removeBike, stepPhysics, worldCars, worldObstacles, worldQuake,
  type ContractQuake, type PhysicsWorld, type SeenCar,
} from '../../src/physics-model/physics/index.ts';
import type { ContractObstacle } from '../../src/physics-model/traffic/npc/contract.ts';
import type { Control } from '../../src/controls/controls.ts';
import type { BikePose } from '../../src/predict/bike-predictor.ts';
import { movePresentationBike } from '../../src/predict/presentation-drive.ts';

export const PENALTY_TICKS = 3 * 30;
const TICK_S = 1 / 30;

export interface DemoScene {
  obstacles: readonly ContractObstacle[];
  cars: readonly SeenCar[];
  quake: ContractQuake | null;
}

type Rider = { id: number; control: Control };

export class DemoPhysics {
  readonly world: PhysicsWorld;
  private readonly standAt = new Map<number, number>();
  private obstacleKey = '';
  private obstacles: Obstacle[] = [];

  constructor(presentation = false) {
    this.world = presentation ? createWorld() : cityWorld(cityPlan);
  }

  /** Puts the motorcycle of a player at a standing start. */
  spawn(id: number, at: { x: number; z: number; heading: number }): void {
    removeBike(this.world, id);
    const p = fromContractPoint(at.x, at.z);
    addBike(this.world, id, { x: p.x, y: p.y, heading: fromContractHeading(at.heading) });
    this.standAt.delete(id);
  }

  has(id: number): boolean {
    return this.world.bikes.has(id);
  }

  /** Nobody moves outside play (lobby, countdown, pause, end). */
  hold(): void {
    for (const bike of this.world.bikes.values()) {
      bike.speed = 0;
      bike.slip = 0;
      bike.sliding = false;
    }
  }

  stepPresentation(riders: readonly Rider[]): void {
    for (const { id, control } of riders) {
      const bike = this.world.bikes.get(id);
      if (bike) movePresentationBike(bike, control, TICK_S, this.world.params.topSpeed);
    }
  }

  /** One server tick. `quakeFall` drops everyone who is still riding. */
  step(tick: number, riders: readonly Rider[], scene: DemoScene, quakeFall: boolean): void {
    const fall = quakeFall ? riders.filter(({ id }) => !this.world.bikes.get(id)?.fallen).map(({ id }) => id) : [];
    for (const id of fall) this.standAt.set(id, tick + PENALTY_TICKS);
    const standUp: number[] = [];
    for (const [id, at] of this.standAt) {
      if (at > tick) continue;
      standUp.push(id);
      this.standAt.delete(id);
    }
    const key = scene.obstacles.map((o) => `${o.id}:${o.type}:${o.segment}:${o.lane}:${o.pos}`).join('|');
    if (key !== this.obstacleKey) {
      this.obstacleKey = key;
      this.obstacles = worldObstacles(this.world, scene.obstacles);
    }
    const out = stepPhysics(this.world, {
      tick,
      dt: TICK_S,
      bikes: riders.map(({ id, control }) => ({ player: id, speedFactor: 1, control })),
      obstacles: this.obstacles,
      npcCars: worldCars(scene.cars),
      quake: worldQuake(scene.quake),
      fall,
      standUp,
    }, CITY_STAGES);
    for (const e of out.events) {
      if (e.kind === 'fall' && !this.standAt.has(e.player)) this.standAt.set(e.player, tick + PENALTY_TICKS);
    }
  }

  penaltyTicks(id: number, tick: number): number {
    const at = this.standAt.get(id);
    return at === undefined ? 0 : Math.max(0, at - tick);
  }

  pose(id: number): BikePose | null {
    const b = this.world.bikes.get(id);
    if (!b) return null;
    const p = { x: b.x, z: -b.y };
    return {
      x: p.x, z: p.z, heading: toContractHeading(b.heading), speed: b.speed, lean: b.lean,
      sliding: b.sliding, fallen: b.fallen,
    };
  }
}
