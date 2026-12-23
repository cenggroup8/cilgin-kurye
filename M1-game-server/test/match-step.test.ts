// The real match (M1-2) in the game loop: joins, answers, phases and the roster in the world.
import { describe, expect, it } from "vitest";
import { SeededRng } from "../src/loop/rng.js";
import { noopAdmin, noopDelivery, noopHazards, runTick, type TickDeps } from "../src/loop/tick.js";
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
  return { world, match, step, tick };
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
