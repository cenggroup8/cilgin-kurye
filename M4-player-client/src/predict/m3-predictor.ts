// The own motorcycle with the M3 physics (#69, #80): the same code as the server,
// so buildings, the outer wall, obstacles, puddles, the earthquake, reverse and
// sliding are predicted like the server does them. Poses here are in contracts
// coordinates (x east, z south, heading in degrees clockwise from north).
import { fromContractHeading, fromContractPoint, toContractHeading } from '../../../M3-physics-traffic/src/common/coords.ts';
import {
  CITY_STAGES, Predictor, setupCityWorld, worldCars, worldObstacles, worldQuake,
  type BikeState, type ContractQuake, type DrawPose, type SeenCar, type WorldPlan,
} from '../../../M3-physics-traffic/src/physics/index.ts';
import type { ContractObstacle } from '../../../M3-physics-traffic/src/traffic/npc/contract.ts';
import type { Control } from './types.ts';

export type { WorldPlan };

export const TICK_S = 1 / 30;

export interface BikePose {
  x: number;
  z: number;
  heading: number;
  speed: number;
  lean: number;
  sliding: boolean;
  fallen: boolean;
}

export interface PredictScene {
  obstacles: readonly ContractObstacle[];
  cars: readonly SeenCar[];
  quake: ContractQuake | null;
}

export class BikePredictor {
  private readonly plan: WorldPlan;
  private predictor: Predictor | null = null;
  private previous: DrawPose | null = null;
  private since = 0;
  private obstacleKey = '';

  constructor(plan: WorldPlan) {
    this.plan = plan;
  }

  get topSpeed(): number {
    return this.predictor?.world.params.topSpeed ?? 15;
  }

  get pending(): number {
    return this.predictor?.pending ?? 0;
  }

  /** Starts again from the server pose (joining, reconnecting, a new player number). */
  reset(player: number, server: BikePose, lastSeq: number): void {
    const p = fromContractPoint(server.x, server.z);
    this.predictor = new Predictor(player, { x: p.x, y: p.y, heading: fromContractHeading(server.heading) }, {
      stages: CITY_STAGES,
      setupWorld: (world) => setupCityWorld(world, this.plan),
    });
    this.obstacleKey = '';
    this.onServerState(server, lastSeq);
  }

  onServerState(server: BikePose, lastSeq: number): void {
    const predictor = this.predictor;
    if (!predictor) return;
    const p = fromContractPoint(server.x, server.z);
    const bike: BikeState = {
      id: predictor.player, x: p.x, y: p.y, heading: fromContractHeading(server.heading),
      speed: server.speed, slip: server.sliding ? predictor.bike.slip : 0, lean: server.lean,
      sliding: server.sliding, fallen: server.fallen, lastSeq,
    };
    predictor.onServerState(bike, lastSeq);
    if (server.fallen) this.previous = null;
  }

  /** Obstacles, NPC cars and the earthquake of the last game state. */
  setScene(scene: PredictScene): void {
    const predictor = this.predictor;
    if (!predictor) return;
    const key = scene.obstacles.map((o) => `${o.id}:${o.type}:${o.segment}:${o.lane}:${o.pos}`).join('|');
    if (key !== this.obstacleKey) {
      this.obstacleKey = key;
      predictor.setScene({ obstacles: worldObstacles(predictor.world, scene.obstacles) });
    }
    predictor.setScene({ npcCars: worldCars(scene.cars), quake: worldQuake(scene.quake) });
  }

  /** One server tick with the control just sent. */
  track(control: Control): void {
    const predictor = this.predictor;
    if (!predictor) return;
    this.previous = predictor.drawPose();
    predictor.step(control);
    this.since = 0;
  }

  /** Time since the last tick; the drawn pose slides from the tick before to the last one. */
  advance(dt: number): void {
    this.since += dt;
  }

  pose(): BikePose | null {
    const predictor = this.predictor;
    if (!predictor) return null;
    const now = predictor.drawPose();
    const before = this.previous;
    const t = before ? Math.min(1, this.since / TICK_S) : 1;
    const x = before ? before.x + (now.x - before.x) * t : now.x;
    const y = before ? before.y + (now.y - before.y) * t : now.y;
    const heading = before ? before.heading + wrap(now.heading - before.heading) * t : now.heading;
    const lean = before ? before.lean + (now.lean - before.lean) * t : now.lean;
    return {
      x, z: -y, heading: toContractHeading(heading), speed: now.speed, lean,
      sliding: now.sliding, fallen: now.fallen,
    };
  }
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
