// Sabit adımlı oyun döngüsü (M1-1).
// 30 tick/s zamanlayıcı. Drift telafisi yapar.
//
// Geride kalınca (I2, #157): tick atlanmaz, oyun saati gerçek saatten kopmaz. Biriken tick'ler
// sırayla işlenir; bir adımda en fazla MAX_TICKS_PER_STEP tick koşulur, sonra ağ mesajları
// işlensin diye olay döngüsüne dönülür ve kalan tick'ler bir sonraki adımda işlenir.

import type { SeededRng } from "./rng.js";
import type { TickDeps } from "./tick.js";
import type { TickInput } from "./types.js";
import type { WorldState } from "../state/world.js";
import { TICK_RATE } from "../state/world.js";
import { emptyTickInput } from "./types.js";
import { runTick } from "./tick.js";

const TICK_MS = 1000 / TICK_RATE; // ~33.33ms

/** Ticks run in one step before the loop gives the event loop a turn (network, timers). */
export const MAX_TICKS_PER_STEP = 5;

export type InputProvider = () => TickInput;

/** How the real time loop keeps up, for the admin's graphs and the server log. */
export interface LoopStats {
  /** Ticks run by the timer. */
  ticks: number;
  /** Steps in which more than one tick had to run (the loop was behind). */
  lateSteps: number;
  /** Most ticks that were waiting at the start of one step. */
  maxBacklog: number;
  /** Longest single tick, ms. */
  maxTickMs: number;
}

export class GameLoop {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private readonly counters: LoopStats = { ticks: 0, lateSteps: 0, maxBacklog: 0, maxTickMs: 0 };

  constructor(
    private readonly world: WorldState,
    private readonly rng: SeededRng,
    private readonly deps: TickDeps,
    private readonly getInput: InputProvider = emptyTickInput,
  ) {}

  start(): void {
    if (this.timer) return;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.schedule();
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  get stats(): Readonly<LoopStats> {
    return { ...this.counters };
  }

  get running(): boolean {
    return this.timer !== null;
  }

  /** Run exactly `count` ticks synchronously. For tests and replay. */
  runSync(count: number, inputProvider?: (tick: number) => TickInput): void {
    for (let i = 0; i < count; i++) {
      const input = inputProvider ? inputProvider(this.world.tick) : this.getInput();
      runTick(this.world, input, this.rng, this.deps);
    }
  }

  private schedule(): void {
    this.timer = setTimeout(() => this.step(), 1);
  }

  private step(): void {
    const now = performance.now();
    this.accumulator += now - this.lastTime;
    this.lastTime = now;

    const backlog = Math.floor(this.accumulator / TICK_MS);
    if (backlog > this.counters.maxBacklog) this.counters.maxBacklog = backlog;
    if (backlog > 1) this.counters.lateSteps++;

    // Every waiting tick runs, in order; none is dropped. At most MAX_TICKS_PER_STEP now,
    // the rest in the next step, so a long backlog does not block the network.
    let ticks = 0;
    while (this.accumulator >= TICK_MS && ticks < MAX_TICKS_PER_STEP) {
      const input = this.getInput();
      const t0 = performance.now();
      runTick(this.world, input, this.rng, this.deps);
      const ms = performance.now() - t0;
      if (ms > this.counters.maxTickMs) this.counters.maxTickMs = ms;
      this.accumulator -= TICK_MS;
      this.counters.ticks++;
      ticks++;
    }

    if (this.timer !== null) this.schedule();
  }
}
