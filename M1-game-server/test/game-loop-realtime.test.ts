// The real time loop (M1-1, I2 #157): 30 ticks a second, and a late loop runs every waiting tick.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameLoop, MAX_TICKS_PER_STEP } from "../src/loop/game-loop.js";
import { SeededRng } from "../src/loop/rng.js";
import { noopAdmin, noopDelivery, noopHazards, simpleMatch, type TickDeps } from "../src/loop/tick.js";
import { emptyTickInput } from "../src/loop/types.js";
import { createInitialWorld } from "../src/state/world.js";
import { createFakeM3 } from "./fakes/fake-m3.js";

function setup() {
  const world = createInitialWorld();
  const inputs: number[] = [];
  const deps: TickDeps = {
    admin: noopAdmin,
    match: simpleMatch,
    delivery: noopDelivery,
    hazards: noopHazards,
    m3: createFakeM3(),
    hooks: [{ afterTick: (w) => { inputs.push(w.tick); } }],
  };
  let n = 0;
  const loop = new GameLoop(world, new SeededRng(1), deps, () => ({ ...emptyTickInput(), controls: [{ player: 0, seq: ++n, throttle: 1, brake: 0, steer: 0 }] }));
  return { world, loop, inputs };
}

describe("GameLoop in real time", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
  afterEach(() => vi.useRealTimers());

  it("runs 30 ticks in a second", () => {
    const { world, loop } = setup();
    loop.start();
    vi.advanceTimersByTime(1000);
    loop.stop();
    expect(world.tick).toBeGreaterThanOrEqual(29);
    expect(world.tick).toBeLessThanOrEqual(30);
  });

  it("after a stall it runs every waiting tick in order, a few per step, and keeps the clock", () => {
    const { world, loop, inputs } = setup();
    loop.start();
    vi.advanceTimersByTime(100);
    const before = world.tick;
    // The process stalls for 2 s (garbage collection, a slow disk): no timer fires.
    // The fake clock jumps 2 s without running the timers in between.
    const now = performance.now.bind(performance);
    performance.now = () => now() + 2000;
    vi.advanceTimersByTime(1);
    // One step runs only a few ticks, then gives the network a turn.
    expect(world.tick - before).toBeLessThanOrEqual(MAX_TICKS_PER_STEP);
    vi.advanceTimersByTime(100);
    loop.stop();
    // No tick is dropped: 2.2 s of game time ran.
    expect(world.tick).toBeGreaterThanOrEqual(Math.floor(2200 / (1000 / 30)) - 1);
    expect(inputs).toEqual(Array.from({ length: inputs.length }, (_, i) => i + 1));
    expect(loop.stats.maxBacklog).toBeGreaterThanOrEqual(59);
    expect(loop.stats.lateSteps).toBeGreaterThan(0);
    expect(loop.stats.ticks).toBe(world.tick);
  });
});
