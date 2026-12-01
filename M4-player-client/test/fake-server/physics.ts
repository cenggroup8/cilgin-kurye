// The demo server rides every motorcycle with the M3 physics, like M1 will:
// buildings, the outer wall, obstacles, puddles, the earthquake, reverse,
// sliding, crashes and a fall penalty after which the rider stands up.
import { readFileSync } from 'node:fs';
import { fromContractHeading, fromContractPoint, toContractHeading } from '../../../M3-physics-traffic/src/common/coords.ts';
import type { Obstacle } from '../../../M3-physics-traffic/src/common/types.ts';
import {
  CITY_STAGES, addBike, cityWorld, removeBike, stepPhysics, worldCars, worldObstacles, worldQuake,
  type ContractQuake, type SeenCar, type WorldPlan,
} from '../../../M3-physics-traffic/src/physics/index.ts';
import type { ContractObstacle } from '../../../M3-physics-traffic/src/traffic/npc/contract.ts';
import type { Control } from '../../src/controls/controls.ts';
import type { BikePose } from '../../src/predict/m3-predictor.ts';

export const PENALTY_TICKS = 3 * 30;
const TICK_S = 1 / 30;

export function readCityPlan(): WorldPlan {
  return JSON.parse(readFileSync(new URL('../../../contracts/city_plan.json', import.meta.url), 'utf8')) as WorldPlan;
}

export interface DemoScene {
  obstacles: readonly ContractObstacle[];
  cars: readonly SeenCar[];
  quake: ContractQuake | null;
}

export class DemoPhysics {
  readonly world = cityWorld(readCityPlan());
  private readonly standAt = new Map<number, number>();
  private obstacleKey = '';
  private obstacles: Obstacle[] = [];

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

  /** One server tick. `quakeFall` drops everyone who is still riding. */
  step(tick: number, riders: readonly { id: number; control: Control }[], scene: DemoScene, quakeFall: boolean): void {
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
