// I10 (#165): the LED board in the game server, with M2-4's board emulator on real sockets.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { BoardEmu } from "../../M2-network/test/fakes/boardEmu.js";
import { startGameServer } from "../src/game-server.js";
import { replayGame } from "../src/replay.js";

async function setup(onTestFinished: (fn: () => void | Promise<void>) => void, logDir: string | false = false) {
  const server = await startGameServer({ port: 0, logDir, boardPort: 0, boardHost: "127.0.0.1", seed: 1, match: { countdownTicks: 1 } });
  onTestFinished(() => server.close());
  const emu = new BoardEmu({ host: "127.0.0.1", port: server.board!.listenPort });
  onTestFinished(() => emu.close());
  await emu.start();
  await waitFor(() => (emu.connected && emu.configs.length > 0 && server.board!.port.connected ? true : undefined));

  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => panel.close());
  let id = 0;
  const command = async (name: string, args = {}) => {
    panel.send({ t: "cmd", id: ++id, name, args });
    return waitFor(() => panel.messages.find((m) => m.t === "reply" && m.id === id));
  };
  return { server, emu, panel, command };
}

it("the board gets the config and the board state of the real match", async ({ onTestFinished }) => {
  const { server, emu } = await setup(onTestFinished);
  expect(emu.configs[0]!.d).toMatchObject({ plan: "0.3.0", bright: 0.5, max_ma: 8000 });
  expect((emu.configs[0]!.d as { tones: unknown[] }).tones).toHaveLength(8);
  await waitFor(() => (emu.states.length > 0 ? true : undefined));
  expect(emu.states.at(-1)!.d).toMatchObject({ ph: 0 }); // lobby
  expect(server.board!.link.metrics().connected).toBe(true);
});

it("in the lobby the board shows only the players who joined, not the empty places", async ({ onTestFinished }) => {
  const { server, emu } = await setup(onTestFinished);
  type S = { ph: number; p: number[][] };
  await waitFor(() => (emu.states.length > 0 ? true : undefined));
  expect((emu.states.at(-1)!.d as S).p).toEqual([]);
  const phone = await TestLink.open(server.m2.port);
  onTestFinished(() => phone.close());
  await phone.hello("key-a", server.m2.gameCode.value, "Ali");
  phone.send({ t: "join", team: 2 });
  await phone.next("joined");
  await waitFor(() => ((emu.states.at(-1)!.d as S).p.length > 0 ? true : undefined));
  const s = emu.states.at(-1)!.d as S;
  expect(s.ph).toBe(0);
  expect(s.p.map((p) => p.slice(0, 4))).toEqual([[0, 2, 0, 1]]); // player 0, team 2, light, in game
  // Waits at the purple store (18, 482 m), not at (0, 0): the blue corner.
  expect(s.p[0]![4]).toBeCloseTo(18 / 500, 2);
  expect(s.p[0]![5]).toBeCloseTo(482 / 500, 2);
});

it("a hit on the board starts the earthquake in M1 and reaches the admin and the phones", async ({ onTestFinished }) => {
  const { server, emu, panel, command } = await setup(onTestFinished);
  expect(await command("start")).toMatchObject({ ok: true });
  await waitFor(() => (server.world.phase === "playing" ? true : undefined));

  emu.hit(6, 2); // the sensor is on at the start
  await waitFor(() => (server.world.quake ? true : undefined));
  // Every earthquake is a strong one (quake.min_magnitude), and it reaches the whole city.
  expect(server.world.quake).toMatchObject({ magnitude: 8, radius: 600 });
  expect(server.admin.hazards.quakes.active).toMatchObject({ source: "hand", zone: 2 });
  const board = await waitFor(() => panel.messages.find((m) => m.t === "board" && m.board?.quake));
  expect(board.board.quake).toMatchObject({ mag: 6, zone: 2 });
  // The board state now carries the earthquake (`eq` not empty).
  await waitFor(() => (((emu.states.at(-1)?.d as { eq: unknown[] } | undefined)?.eq.length ?? 0) > 0 ? true : undefined));
});

it("a hit does not count while the admin has the sensor off", async ({ onTestFinished }) => {
  const { server, emu, command } = await setup(onTestFinished);
  expect(await command("start")).toMatchObject({ ok: true });
  await waitFor(() => (server.world.phase === "playing" ? true : undefined));

  expect(await command("param_set", { name: "board.hit_sensor", value: 0 })).toMatchObject({ ok: true });
  emu.hit(9, 4);
  await new Promise((r) => setTimeout(r, 300));
  expect(server.world.quake).toBeNull();
  expect(await command("param_set", { name: "board.hit_sensor", value: 1 })).toMatchObject({ ok: true });
  emu.hit(6, 2);
  await waitFor(() => (server.world.quake ? true : undefined));
});

it("the admin earthquake makes the board shake; with no board event M1 starts it after the wait (K11)", async ({ onTestFinished }) => {
  const { server, emu, command } = await setup(onTestFinished);
  await command("start");
  await waitFor(() => (server.world.phase === "playing" ? true : undefined));

  expect(await command("quake", { mag: 5, zone: 8 })).toMatchObject({ ok: true });
  await waitFor(() => (emu.vibrates.length === 1 ? true : undefined));
  expect(emu.vibrates[0]!.d).toMatchObject({ mask: 8, duty: 1, ms: 10_000 });
  expect(server.admin.hazards.quakes.active).toBeNull(); // waits for the board
  // The emulator sends no motor event: after 1.5 s of game time the quake starts anyway.
  await waitFor(() => (server.admin.hazards.quakes.active ? true : undefined), 4000);
  expect(server.admin.hazards.quakes.active).toMatchObject({ source: "admin", zone: 8, magnitude: 8 }); // raised from 5 (quake.min_magnitude)
});

it("a pause stops the motors, and they shake on for the rest of the earthquake after it", async ({ onTestFinished }) => {
  const { server, emu, command } = await setup(onTestFinished);
  await command("start");
  await waitFor(() => (server.world.phase === "playing" ? true : undefined));
  await command("quake", { mag: 5, zone: 8 });
  await waitFor(() => (server.admin.hazards.quakes.active ? true : undefined), 4000); // after the 1.5 s wait

  expect(await command("pause")).toMatchObject({ ok: true });
  await waitFor(() => (emu.vibrates.length === 2 ? true : undefined));
  expect(emu.vibrates[1]!.d).toMatchObject({ mask: 15, duty: 0, ms: 0 });
  await new Promise((r) => setTimeout(r, 200));
  expect(emu.vibrates).toHaveLength(2); // one stop for one pause

  expect(await command("resume")).toMatchObject({ ok: true });
  await waitFor(() => (emu.vibrates.length === 3 ? true : undefined));
  const rest = emu.vibrates[2]!.d as { mask: number; duty: number; ms: number };
  expect(rest).toMatchObject({ mask: 8, duty: 1 });
  expect(rest.ms).toBeGreaterThan(5000);
  expect(rest.ms).toBeLessThan(8700); // 10 s without what was before the pause
});

it("the end of the game and a reset stop the motors for good", async ({ onTestFinished }) => {
  const { server, emu, command } = await setup(onTestFinished);
  for (const stop of [["end"], ["pause", "reset"], ["reset"]]) {
    const before = emu.vibrates.length;
    await command("start");
    await waitFor(() => (server.world.phase === "playing" ? true : undefined));
    expect(await command("quake", { mag: 8, zone: -1 })).toMatchObject({ ok: true });
    for (const name of stop) expect(await command(name)).toMatchObject({ ok: true });
    await waitFor(() => (emu.vibrates.length >= before + 2 ? true : undefined));
    if (stop.at(-1) !== "reset") await command("reset");
    await command("start"); // a new game does not go on with the old shaking
    await waitFor(() => (server.world.phase === "playing" ? true : undefined));
    await new Promise((r) => setTimeout(r, 150));
    expect(emu.vibrates.slice(before).map((v) => (v.d as { duty: number }).duty > 0)).toEqual([true, false]);
    await command("reset");
  }
});

it("the admin's brightness goes to the board as a new config", async ({ onTestFinished }) => {
  const { emu, command } = await setup(onTestFinished);
  expect(await command("param_set", { name: "board.brightness", value: 0.8 })).toMatchObject({ ok: true });
  await waitFor(() => (emu.configs.length === 2 ? true : undefined));
  const d = emu.configs[1]!.d as { bright: number; max_ma: number };
  expect(d.bright).toBeCloseTo(0.8, 5); // floats travel as float32
  expect(d.max_ma).toBe(8000);
});

it("without a board link there is no board and the M6 parameters are refused", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, seed: 1, logDir: false });
  onTestFinished(() => server.close());
  expect(server.board).toBeNull();
  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => panel.close());
  panel.send({ t: "cmd", id: 1, name: "param_set", args: { name: "board.brightness", value: 0.8 } });
  expect(await panel.next("reply")).toMatchObject({ ok: false, error: "owner_not_connected" });
});

it("the board link follows the shared network settings, so the admin's board.* values reach it", async ({ onTestFinished }) => {
  const { NetemSettings } = await import("../../M2-network/src/netem/netem.js");
  const { InputQueue } = await import("../../M2-network/src/queue/inputQueue.js");
  const { Match } = await import("../../M1-game-server/src/match/match.js");
  const { startBoard } = await import("../src/board.js");
  const netem = new NetemSettings();
  netem.setParam("board.down.delay_ms", 400);
  const board = await startBoard({ board() {} }, new InputQueue(), new Match(), {
    port: 0, host: "127.0.0.1", plan: "0.3.0", stores: [], brightness: 0.5, maxMa: 8000, netem,
  });
  onTestFinished(() => board.close());
  const emu = new BoardEmu({ host: "127.0.0.1", port: board.listenPort });
  onTestFinished(() => emu.close());
  const t0 = Date.now();
  await emu.start();
  await waitFor(() => (emu.configs.length > 0 ? true : undefined), 3000);
  expect(Date.now() - t0).toBeGreaterThanOrEqual(350);
});

it("the admin's board.* network values reach the board link of the game server", async ({ onTestFinished }) => {
  const { emu, command } = await setup(onTestFinished);
  expect(await command("param_set", { name: "board.down.delay_ms", value: 400 })).toMatchObject({ ok: true });
  const t0 = Date.now();
  expect(await command("param_set", { name: "board.brightness", value: 0.8 })).toMatchObject({ ok: true });
  await waitFor(() => (emu.configs.length === 2 ? true : undefined), 3000);
  expect(Date.now() - t0).toBeGreaterThanOrEqual(350);
});

it("a game with a board plays back without one to the same game: the wait for the board is in the recording", async ({ onTestFinished }) => {
  const { server, emu, command } = await setup(onTestFinished, mkdtempSync(join(tmpdir(), "server-board-")));
  await command("start");
  await waitFor(() => (server.world.phase === "playing" ? true : undefined));
  expect(await command("quake", { mag: 6, zone: 4 })).toMatchObject({ ok: true });
  await waitFor(() => (emu.vibrates.length === 1 ? true : undefined));
  expect(server.admin.hazards.quakes.active).toBeNull(); // the live game waited (K11)
  await waitFor(() => (server.admin.hazards.quakes.active ? true : undefined), 4000);
  const snapshot = (s: typeof server) => JSON.parse(JSON.stringify({
    tick: s.world.tick, poses: s.world.poses, obstacles: s.world.obstacles, quake: s.world.quake,
    scores: s.world.scores, active: s.admin.hazards.quakes.active,
  }));
  await server.close(); // writes the recording to its end
  const before = snapshot(server);
  expect(before.active).not.toBeNull();

  const replay = await replayGame(readFileSync(server.log.file!, "utf8"), { match: { countdownTicks: 1 } });
  onTestFinished(() => replay.close());
  expect(replay.board).toBeNull();
  expect(snapshot(replay)).toEqual(before);
}, 30_000);

it("the admin's board.state_hz changes how often the board gets the state", async ({ onTestFinished }) => {
  const { server, command } = await setup(onTestFinished);
  const rate = async () => {
    const before = server.board!.link.metrics().statesSent;
    await new Promise((r) => setTimeout(r, 1000));
    return server.board!.link.metrics().statesSent - before;
  };
  expect(await command("param_set", { name: "board.state_hz", value: 10 })).toMatchObject({ ok: true });
  const slow = await rate();
  expect(await command("param_set", { name: "board.state_hz", value: 30 })).toMatchObject({ ok: true });
  expect(await rate()).toBeGreaterThan(slow * 1.8);
});
