// The real match (M1-2) in the game loop: joins, answers, phases and the roster in the world.
import { describe, expect, it } from "vitest";
import { SeededRng } from "../src/loop/rng.js";
import { ControlQueue, noopAdmin, noopDelivery, noopHazards, runTick, type TickDeps } from "../src/loop/tick.js";
import { emptyTickInput, type TickInput } from "../src/loop/types.js";
import { Match } from "../src/match/match.js";
import { matchControl, RealMatchStep } from "../src/match/match-step.js";
import { createInitialWorld } from "../src/state/world.js";
import { createFakeM3 } from "./fakes/fake-m3.js";

function setup() {
  const world = createInitialWorld();
  const match = new Match({ countdownTicks: 3, gameTicks: 10, lostWaitTicks: 5 });
  const step = new RealMatchStep(match);
  const deps: TickDeps = {
    admin: noopAdmin,
    match: step,
    delivery: noopDelivery,
    hazards: noopHazards,
    m3: createFakeM3(),
    hooks: [],
  };
  const rng = new SeededRng(1);
  const tick = (input: Partial<TickInput> = {}) => runTick(world, { ...emptyTickInput(), ...input }, rng, deps);
  return { world, match, step, deps, tick };
}

const join = (playerKey: string, playerNo: number, team: number, name = playerKey) => ({ playerKey, playerNo, team, name });

describe("RealMatchStep", () => {
  it("answers every join of the tick and puts the player in the world", () => {
    const { world, tick } = setup();
    tick({ joins: [join("a", 0, 1, "Ali")] });
    expect(world.joinAnswers).toEqual([{ playerKey: "a", ok: true, team: 1 }]);
    expect(world.players[0]).toMatchObject({ team: 1, name: "Ali", isBot: false, connected: true, playerKey: "a", disconnectTick: -1 });
    expect(world.phase).toBe("lobby");
  });

  it("refuses a full team and keeps answers only for one tick", () => {
    const { world, tick } = setup();
    tick({ joins: [join("a", 0, 2), join("b", 1, 2), join("c", 2, 2)] });
    expect(world.joinAnswers).toEqual([
      { playerKey: "a", ok: true, team: 2 },
      { playerKey: "b", ok: true, team: 2 },
      { playerKey: "c", ok: false },
    ]);
    expect(world.players[2]).toMatchObject({ name: "", connected: false, isBot: true });
    tick();
    expect(world.joinAnswers).toEqual([]);
  });

  it("marks lost and returning players", () => {
    const { world, tick } = setup();
    tick({ joins: [join("a", 0, 0)] });
    tick({ disconnects: [{ playerKey: "a" }] });
    expect(world.players[0]).toMatchObject({ connected: false });
    expect(world.players[0]!.disconnectTick).toBeGreaterThanOrEqual(0);
    tick({ reconnects: [{ playerKey: "a" }] });
    expect(world.players[0]).toMatchObject({ connected: true, disconnectTick: -1 });
  });

  it("start through the admin control: bots fill places, countdown, play, end", () => {
    const { world, match, tick } = setup();
    tick({ joins: [join("a", 0, 0)] });
    expect(matchControl(match, world).start(1)).toEqual({ ok: true });
    tick();
    expect(world.phase).toBe("countdown");
    expect(world.players[7]).toMatchObject({ name: "Bot 7", isBot: true, connected: true });
    for (let i = 0; i < 3; i++) tick();
    expect(world.phase).toBe("playing");
    for (let i = 0; i < 10; i++) tick();
    expect(world.phase).toBe("ended");
    expect(world.gameTimeTicks).toBe(10);
  });

  it("reset sends the bots away and the humans stay", () => {
    const { world, match, tick } = setup();
    tick({ joins: [join("a", 0, 0)] });
    const control = matchControl(match, world);
    control.start(2);
    tick();
    control.reset();
    tick();
    expect(world.phase).toBe("lobby");
    expect(world.players.filter((p) => p.name !== "").map((p) => p.index)).toEqual([0]);
  });
});

describe("the controls of a new game", () => {
  const control = (player: number, seq: number, throttle = 1) => ({ player, seq, throttle, brake: 0, steer: 0.5 });
  const still = (player: number) => ({ player, seq: 0, throttle: 0, brake: 0, steer: 0 });

  function game() {
    const s = setup();
    const queue = new ControlQueue(8);
    s.deps.controlQueue = queue;
    s.tick({ joins: [join("a", 0, 0)] });
    const start = () => expect(matchControl(s.match, s.world).start(0)).toEqual({ ok: true });
    return { ...s, queue, start };
  }

  it("start with no old numbers, values or waiting controls, so a new phone drives at once", () => {
    const { world, queue, tick, start } = game();
    tick({ controls: [control(0, 5000), control(0, 5001), control(0, 5002)] });
    expect(world.controls[0]!.seq).toBe(5000);
    start();
    tick();
    expect(world.phase).toBe("countdown");
    expect(world.controls[0]).toEqual(still(0));
    expect(queue.pending(0)).toBe(0);
    tick({ controls: [control(0, 1)] });
    expect(world.controls[0]).toMatchObject({ seq: 1, throttle: 1 });
  });

  it("a phone that keeps its page open goes on with its own numbers", () => {
    const { world, tick, start } = game();
    tick({ controls: [control(0, 5000)] });
    start();
    tick();
    tick({ controls: [control(0, 5001, 0.7)] });
    expect(world.controls[0]).toMatchObject({ seq: 5001, throttle: 0.7 });
  });

  it("also when reset and start come in the same tick", () => {
    for (const ticks of [1, 4]) { // in the countdown, in the game
      const { world, match, tick, start } = game();
      start();
      for (let i = 0; i < ticks; i++) tick();
      tick({ controls: [control(0, 5000)] });
      expect(match.reset()).toEqual({ ok: true });
      start();
      tick();
      expect(world.phase).toBe("countdown");
      expect(world.controls[0]).toEqual(still(0));
    }
  });

  it("a countdown that starts again after a pause is the same game", () => {
    const { world, match, tick, start } = game();
    start();
    tick();
    tick({ controls: [control(0, 5000)] });
    expect(match.pause()).toEqual({ ok: true });
    tick();
    expect(match.resume()).toEqual({ ok: true });
    tick();
    expect(world.phase).toBe("countdown");
    expect(world.controls[0]).toMatchObject({ seq: 5000, throttle: 1 });
  });
});
