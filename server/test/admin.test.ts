import { expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer } from "../src/game-server.js";

it("shares admin commands, hazards and live metrics with the panel and the joined phone", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, seed: 1, match: { countdownTicks: 1 }, logDir: false });
  onTestFinished(() => server.close());
  const phone = await TestLink.open(server.m2.port);
  onTestFinished(() => phone.close());
  await phone.hello("courier", server.m2.gameCode.value);
  phone.send({ t: "join", team: 0 });
  await phone.next("joined");

  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => panel.close());
  panel.send({ t: "snapshot_get" });
  const initial = await panel.next("snapshot");
  expect(initial.state.phase).toBe("lobby");
  expect(initial.params).toContainEqual(expect.objectContaining({ name: "game.bots" }));

  let id = 0;
  async function command(name: string, args = {}, error?: string) {
    panel.send({ t: "cmd", id: ++id, name, args });
    const reply = await waitFor(() => panel.messages.find(m => m.t === "reply" && m.id === id));
    expect(reply).toEqual(error ? { t: "reply", id, ok: false, error } : { t: "reply", id, ok: true });
  }

  const quake = { mag: 5, zone: 4 };
  await command("quake", quake, "wrong_phase");
  await command("new_code");
  expect(server.m2.gameCode.value).not.toBe(initial.state.gameCode);
  await command("param_set", { name: "game.bots", value: 0 });
  expect(await panel.next("param")).toMatchObject({ name: "game.bots", value: 0 });
  await command("start");
  expect(server.match.roster).toHaveLength(1);
  // The arrow to the target: off in a new game, only the admin turns it on, and off again.
  const arrow = (on: boolean) => waitFor(() => phone.messages.filter(m => m.t === "state").at(-1)?.s.compass === on || undefined);
  await arrow(false);
  await command("param_set", { name: "game.compass", value: 1 });
  await arrow(true);
  await command("param_set", { name: "game.compass", value: 0 });
  await arrow(false);
  await command("pause");
  expect(server.world.phase).toBe("paused");
  await command("resume");
  const obstacle = { type: "puddle", segment: 2, lane: 1, pos: 0.5 };
  await command("obstacle_add", obstacle);
  const state = await waitFor(() => panel.messages.find(m => m.state?.obstacles.some((o: { type: string }) => o.type === "puddle")));
  expect(state.state).toMatchObject({ phase: "playing", gameCode: server.m2.gameCode.value });
  const puddle = state.state.obstacles.find((o: { type: string }) => o.type === "puddle");
  expect(puddle).toMatchObject(obstacle);
  await command("obstacle_remove", { id: puddle.id });
  await command("quake", quake);
  expect((await panel.next("board")).board.quake).toMatchObject(quake);
  const frame = await waitFor(() => phone.messages.find(m => m.s?.quake?.active));
  expect(frame.s.quake).toMatchObject({ magnitude: 5, centerX: 250, centerZ: 250 });
  expect((await panel.next("metrics")).samples).toContainEqual(expect.objectContaining({ name: "score.0" }));

  const second = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => second.close());
  second.send({ t: "snapshot_get" });
  const snapshot = await second.next("snapshot");
  expect(snapshot.board.quake).toMatchObject(quake);
  expect(snapshot.marks.filter((m: { name: string }) => m.name === "quake")).toHaveLength(1);
  expect(snapshot.metrics.length).toBeGreaterThan(0);
  second.send({ t: "cmd", id: 1, name: "end" });
  expect(await second.next("reply")).toMatchObject({ ok: true });
  expect(server.world.phase).toBe("ended");
  second.send({ t: "cmd", id: 2, name: "reset" });
  await waitFor(() => server.world.phase === "lobby" || undefined);
  expect(server.world.quake).toBeNull();
  expect(server.world.obstacles).toEqual([]);
});

it("does not send a queued reply to the replacement admin with the same command ID", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, run: false, logDir: false });
  onTestFinished(() => server.close());
  const first = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => first.close());
  first.send({ t: "cmd", id: 1, name: "pause" });
  await waitFor(() => server.queue.totals.adminCommands === 1 || undefined);
  const second = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => second.close());
  second.send({ t: "cmd", id: 1, name: "start" });
  await waitFor(() => server.queue.totals.adminCommands === 2 || undefined);
  server.tick();
  expect(await second.next("reply")).toEqual({ t: "reply", id: 1, ok: true });
});

it("passes the network queue values of a phone from the panel to M2 (I8)", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, seed: 1 });
  onTestFinished(() => server.close());
  const phone = await TestLink.open(server.m2.port);
  onTestFinished(() => phone.close());
  await phone.hello("courier", server.m2.gameCode.value);
  const conn = server.m2.registry.playerConns().find(c => c.playerNo === 0)!.connId;

  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => panel.close());
  panel.send({ t: "cmd", id: 1, name: "param_set", args: { name: "net.0.down.delay_ms", value: 150 } });
  expect(await panel.next("reply")).toEqual({ t: "reply", id: 1, ok: true });
  expect(server.m2.netem.get(0, "down")).toEqual({ delayMs: 150, jitterMs: 0, lossPct: 0 });

  // The phone now gets what the server sends 150 ms later.
  const start = performance.now();
  server.m2.send(conn, { t: "net" });
  await waitFor(() => phone.messages.find(m => m.t === "net"));
  expect(performance.now() - start).toBeGreaterThanOrEqual(135);
});

it("brings the start values back without a LED board", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, seed: 1, logDir: false });
  onTestFinished(() => server.close());
  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => panel.close());
  const command = async (id: number, name: string, args: Record<string, unknown>) => {
    panel.send({ t: "cmd", id, name, args });
    return waitFor(() => panel.messages.find((m) => m.t === "reply" && m.id === id));
  };
  panel.send({ t: "params_get" });
  const start = (await panel.next("params")).list;

  expect((await command(1, "param_set", { name: "game.bots", value: 0 })).ok).toBe(true);
  expect((await command(2, "param_set", { name: "physics.top_speed_mps", value: 15 })).ok).toBe(true);
  panel.messages.length = 0;
  expect(await command(3, "param_reset", {})).toMatchObject({ ok: true });
  expect((await panel.next("params")).list).toEqual(start);
});
