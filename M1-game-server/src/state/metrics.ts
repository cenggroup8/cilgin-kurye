// Metrikler (M1-1, plan 3.5).
// Saniyede 2 kez (her 15 tick'te) toplanır, kısa geçmiş tutulur.

import type { WorldState } from "./world.js";
import { TICK_RATE } from "./world.js";
import type { PostTickHook } from "../loop/tick.js";
import type { TickInput } from "../loop/types.js";

const METRIC_INTERVAL = TICK_RATE / 2; // 15 ticks = 0.5s
const HISTORY_SIZE = 60; // 30 seconds of history

/**
 * Network metrics of one phone, from M2 (v2.1 M2 5.3 "To M1: network metrics").
 * Same values as M2-3's `NetMeasure`; the modules are separate packages, so the shape is
 * written here again.
 */
export interface NetMetric {
  player: number;
  pingMs: number;
  jitterMs: number;
  fps: number;
}

export interface MetricsSample {
  tick: number;
  gameTimeSeconds: number;
  scores: number[];
  speeds: number[];
  falls: number[];     // cumulative per player
  npcCount: number;
  meanNpcSpeed: number;
  /** The newest network metrics of the phones that M2 gave (empty before the first ping round). */
  network: NetMetric[];
}

export class MetricsCollector implements PostTickHook {
  readonly history: MetricsSample[] = [];
  private fallCounts: number[];
  private ticksSinceLastSample = 0;
  private net: NetMetric[] = [];

  constructor(playerCount: number) {
    this.fallCounts = Array.from({ length: playerCount }, () => 0);
  }

  /** M2 gives the network metrics of the phones after each ping round (twice per second). */
  setNetwork(metrics: readonly NetMetric[]): void {
    this.net = metrics.map((m) => ({ ...m }));
  }

  /** The newest network metrics (kept when the collector is made again after a reset). */
  get network(): readonly NetMetric[] {
    return this.net;
  }

  /** Called when M3 reports a fall. */
  recordFall(player: number): void {
    if (player >= 0 && player < this.fallCounts.length) {
      this.fallCounts[player]!++;
    }
  }

  afterTick(world: Readonly<WorldState>, _input: TickInput): void {
    this.ticksSinceLastSample++;
    if (this.ticksSinceLastSample < METRIC_INTERVAL) return;
    this.ticksSinceLastSample = 0;

    const sample: MetricsSample = {
      tick: world.tick,
      gameTimeSeconds: world.gameTimeTicks / TICK_RATE,
      scores: world.scores.map((s) => s.score),
      speeds: world.poses.map((p) => p.speed),
      falls: [...this.fallCounts],
      npcCount: world.npcCars.length,
      meanNpcSpeed:
        world.npcCars.length > 0
          ? world.npcCars.reduce((sum, c) => sum + c.speed, 0) / world.npcCars.length
          : 0,
      network: this.net.map((m) => ({ ...m })),
    };

    this.history.push(sample);
    if (this.history.length > HISTORY_SIZE) {
      this.history.splice(0, this.history.length - HISTORY_SIZE);
    }
  }

  /** Returns the full history for reconnecting admin. */
  getHistory(): readonly MetricsSample[] {
    return this.history;
  }

  /** Returns the latest sample, or null if none yet. */
  latest(): MetricsSample | null {
    return this.history.length > 0 ? this.history[this.history.length - 1]! : null;
  }
}
