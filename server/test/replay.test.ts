// I2 (#157): a recorded game played back on a server that is not on the network is the same game.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer } from "../src/game-server.js";
import { replayGame } from "../src/replay.js";

it("plays a recorded game with a phone, bots, admin commands and an earthquake back to the same world", async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), "server-replay-"));
  const live = await startGameServer({ port: 0, seed: 21, logDir: dir, run: false, match: { countdownTicks: 3 } });
  let closed = false;
  onTestFinished(async () => {
    if (!closed) await live.close();
  });
  const phone = await TestLink.open(live.m2.port);
  const panel = await TestLink.open(live.m2.port, "/ws/admin");
  onTestFinished(() => {
    phone.close();
    panel.close();
  });
  const tickUntil = async (ok: () => boolean) => {
    for (let i = 0; i < 50 && !ok(); i++) {
      live.tick();
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(ok()).toBe(true);
  };

  await phone.hello("key-a", live.m2.gameCode.value, "Ayşe");
  phone.send({ t: "join", team: 2 });
  await tickUntil(() => live.match.roster.length === 1);
  panel.send({ t: "cmd", id: 1, name: "param_set", args: { name: "game.bots", value: 5 } });
  panel.send({ t: "cmd", id: 2, name: "start", args: {} });
  await tickUntil(() => live.world.phase === "playing");
  for (let seq = 1; seq <= 60; seq++) phone.send({ t: "control", seq, throttle: 1, brake: 0, steer: seq > 30 ? 0.4 : 0 });
  await new Promise((r) => setTimeout(r, 50));
  for (let i = 0; i < 300; i++) live.tick();
  panel.send({ t: "cmd", id: 3, name: "quake", args: { mag: 6, zone: -1 } });
  await waitFor(() => panel.messages.find((m) => m.t === "reply" && m.id === 3) ?? (live.tick(), undefined));
  for (let i = 0; i < 300; i++) live.tick();

  const snapshot = (w: typeof live.world) => JSON.parse(JSON.stringify({
    tick: w.tick, phase: w.phase, players: w.players, controls: w.controls, poses: w.poses,
    obstacles: w.obstacles, quake: w.quake, penalties: w.penaltyTicks, scores: w.scores,
  }));
  const before = snapshot(live.world);
  expect(before.controls[0].throttle).toBe(1);
  expect(before.obstacles.length).toBeGreaterThan(0); // the earthquake put road works on the roads
  await live.close();
  closed = true;

  const [file] = readdirSync(dir);
  // Same server settings as the live game (the recording has the seed and the inputs).
  const replay = await replayGame(readFileSync(join(dir, file!), "utf8"), { match: { countdownTicks: 3 } });
  onTestFinished(() => replay.close());
  expect(snapshot(replay.world)).toEqual(before);
}, 60_000);
