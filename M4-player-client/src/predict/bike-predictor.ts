// The phone and its server use the same movement rules in each mode. Poses use
// contract coordinates (x east, z south, heading in degrees clockwise from north).
import { fromContractHeading, fromContractPoint, toContractHeading } from '../physics-model/common/coords.ts';
import {
  CITY_STAGES, Predictor, setupCityWorld, worldCars, worldObstacles, worldQuake,
  type BikeState, type ContractQuake, type DrawPose, type PredictorOptions, type SeenCar, type WorldPlan,
} from '../physics-model/physics/index.ts';
import { MAX_BIKE_SPEED_MPS } from '../physics-model/physics/bike/index.ts';
import type { ContractObstacle } from '../physics-model/traffic/npc/contract.ts';
import { PRESENTATION_STAGES } from './presentation-drive.ts';
import type { Control } from './types.ts';

export type { WorldPlan };

export const TICK_S = 1 / 30;

const STANDS = { throttle: 0, brake: 0, steer: 0 };

export interface BikePose {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** Side speed, m/s, positive to the rider's left; missing when the server does not send it. */
  slip?: number;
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
  private readonly presentation: boolean;
  private speedFactor = 1;
  /** The controls that the server may not have used yet, as the prediction runs them. */
  private sent: Control[] = [];
  /** Ticks after the last server state in which the server lets the motorcycle stand (it gets a package). */
  private holdTicks = 0;

  constructor(plan: WorldPlan, presentation = false) {
    this.plan = plan;
    this.presentation = presentation;
  }

  get topSpeed(): number {
    return this.predictor?.world.params.topSpeed ?? 35;
  }

  get pending(): number {
    return this.predictor?.pending ?? 0;
  }

  /** Starts again from the server pose (joining, reconnecting, a new player number). */
  reset(player: number, server: BikePose, lastSeq: number): void {
    const p = fromContractPoint(server.x, server.z);
    const options: PredictorOptions = this.presentation ? { stages: PRESENTATION_STAGES } : {
      stages: CITY_STAGES,
      setupWorld: (world) => setupCityWorld(world, this.plan),
    };
    this.predictor = new Predictor(player, { x: p.x, y: p.y, heading: fromContractHeading(server.heading) }, options);
    this.obstacleKey = '';
    this.sent = [];
    this.onServerState(server, lastSeq);
  }

  /** `holdTicks`: so many ticks after this state the motorcycle still stands, whatever the rider presses. */
  onServerState(server: BikePose, lastSeq: number, holdTicks = 0): void {
    const predictor = this.predictor;
    if (!predictor) return;
    const p = fromContractPoint(server.x, server.z);
    const bike: BikeState = {
      id: predictor.player, x: p.x, y: p.y, heading: fromContractHeading(server.heading),
      speed: server.speed, slip: server.slip ?? (server.sliding ? predictor.bike.slip : 0), lean: server.lean,
      sliding: server.sliding, fallen: server.fallen, lastSeq,
    };
    this.holdTicks = holdTicks;
    this.sent = this.sent.filter((c) => c.seq > lastSeq);
    // The server does not listen to these: the prediction must not either.
    for (let i = 0; i < Math.min(holdTicks, this.sent.length); i++) Object.assign(this.sent[i]!, STANDS);
    predictor.onServerState(bike, lastSeq);
    if (server.fallen) this.previous = null;
  }

  /** The own team: the depots of the other teams are closed, as on the server. */
  setTeam(team: number): void {
    const predictor = this.predictor;
    predictor?.world.teams.set(predictor.player, team);
  }

  /** Obstacles, NPC cars and the earthquake of the last game state. */
  setScene(scene: PredictScene): void {
    const predictor = this.predictor;
    if (!predictor || this.presentation) return;
    const key = scene.obstacles.map((o) => `${o.id}:${o.type}:${o.segment}:${o.lane}:${o.pos}`).join('|');
    if (key !== this.obstacleKey) {
      this.obstacleKey = key;
      predictor.setScene({ obstacles: worldObstacles(predictor.world, scene.obstacles) });
    }
    predictor.setScene({ npcCars: worldCars(scene.cars), quake: worldQuake(scene.quake) });
  }

  /**
   * The physics values of the server (admin parameters) and the own speed factor. Without them
   * the phone would keep the start values, and above the start top speed it would slow down.
   */
  setPhysics(params: Partial<Record<'topSpeed' | 'grip' | 'gripPuddle' | 'gripQuake' | 'fallSpeed' | 'accidentSpeed', number>>, speedFactor: number): void {
    this.speedFactor = speedFactor;
    const predictor = this.predictor;
    if (!predictor) return;
    predictor.world.params = { ...predictor.world.params, ...params };
  }

  /** Top speed of the own motorcycle: the server's top speed times the own speed factor, within the limit of the physics. */
  get ownTopSpeed(): number {
    return Math.min(MAX_BIKE_SPEED_MPS, this.topSpeed * this.speedFactor);
  }

  /** The control to send: while the package comes into the box the motorcycle stands, like on the server. */
  allowed(control: Control): Control {
    if (!this.predictor || this.sent.length >= this.holdTicks) return control;
    return { ...control, ...STANDS, brake: this.predictor.bike.speed > 0.05 ? 1 : 0 };
  }

  /** One server tick with the control just sent. */
  track(control: Control): void {
    const predictor = this.predictor;
    if (!predictor) return;
    this.previous = predictor.drawPose();
    const own = { ...control };
    if (!predictor.bike.fallen) this.sent.push(own);
    if (this.sent.length > 90) this.sent.shift();
    predictor.step(own, this.speedFactor);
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
