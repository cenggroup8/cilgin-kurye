// Small fake parts for the hazards tests: the clock of M1-2 and the parameters of M1-5.
import type { BoardPort, ClockSource, ParamSource, QuakePlayer, VibrateCommand } from "../src/hazards/estimates.js";

/** Same start values as `param-list.ts` in PR #61 for the names the hazards code reads. */
const START: Record<string, number> = {
  "game.penalty_s": 3,
  "obstacles.heavy_traffic.duration_s": 30,
  "obstacles.road_work.duration_s": 30,
  "obstacles.accident.duration_s": 30,
  "obstacles.puddle.duration_s": 30,
  "obstacles.heavy_traffic.rate_per_min": 1,
  "obstacles.road_work.rate_per_min": 1,
  "obstacles.accident.rate_per_min": 1,
  "obstacles.puddle.rate_per_min": 1,
  "quake.strength": 1,
  // The rules of strength and radius are tested one by one; "the start values" has its own test.
  "quake.min_magnitude": 0,
  "quake.radius_per_mag_m": 10,
  "quake.duration_s": 5,
  "quake.road_close_s": 30,
  // The tests of the fall itself want it at the start of the earthquake; "falls near the end" has its own tests.
  "quake.fall_at": 0,
  "quake.hit_gap_s": 10,
};

export class FakeParams implements ParamSource {
  readonly values = new Map<string, number>(Object.entries(START));

  /** Like `ParamRegistry.get`: an unknown name is a bug, so it throws. */
  get(name: string): number {
    const v = this.values.get(name);
    if (v === undefined) throw new Error(`unknown parameter: ${name}`);
    return v;
  }

  set(name: string, value: number): void {
    this.values.set(name, value);
  }
}

export class FakeClock implements ClockSource {
  clockRunning = true;
}

export const TPS = 30;

/** The board link: remembers every vibrate command. */
export class FakeBoard implements BoardPort {
  connected = true;
  /** False: the board refuses the command. */
  accepts = true;
  readonly sent: VibrateCommand[] = [];

  vibrate(cmd: VibrateCommand): boolean {
    if (!this.connected || !this.accepts) return false;
    this.sent.push(cmd);
    return true;
  }
}

/** Eight players in the corner (0, 0), 354 m from the middle of the city; tests move the ones they need. */
export function farPlayers(): QuakePlayer[] {
  return Array.from({ length: 8 }, () => ({ x: 0, z: 0, fallen: false }));
}
