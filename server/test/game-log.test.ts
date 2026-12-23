// I2 (#157): the game recording on disk and the event log of the admin.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { noopAdmin, noopDelivery, noopHazards } from "../../M1-game-server/src/loop/tick.js";
import { Match } from "../../M1-game-server/src/match/match.js";
import { RealMatchStep } from "../../M1-game-server/src/match/match-step.js";
import { parseRecording } from "../../M1-game-server/src/state/recorder.js";
import { replayFromNdjson } from "../../M1-game-server/src/state/replayer.js";
import { startGameServer, standStillM3 } from "../src/game-server.js";

it("writes every tick to disk, and the recording plays back to the same lobby", async ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), "server-log-"));
  const server = await startGameServer({ port: 0, seed: 7, logDir: dir });
  let closed = false;
  onTestFinished(async () => {
    if (!closed) await server.close();
  });

  const a = await TestLink.open(server.m2.port);
  const b = await TestLink.open(server.m2.port);
  onTestFinished(() => {
    a.close();
    b.close();
  });
  await a.hello("key-a", server.m2.gameCode.value, "Ayşe");
  a.send({ t: "join", team: 2 });
  await a.next("joined");
  await b.hello("key-b", server.m2.gameCode.value, "Berk");
  b.send({ t: "join", team: 0 });
  await b.next("joined");
  a.close();
  await waitFor(() => (server.world.players[0]!.connected ? undefined : true));

  const live = { tick: server.world.tick, players: server.world.players.map((p) => ({ ...p })) };
  await server.close();
  closed = true;

  const files = readdirSync(dir);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatch(/^game-.*-seed7\.ndjson$/);
  const ndjson = readFileSync(join(dir, files[0]!), "utf8");
  const { header, entries } = parseRecording(ndjson);
  expect(header).toMatchObject({ type: "header", seed: 7, tickRate: 30 });
  // Every tick, none missing, from the first one.
  expect(entries.map((e) => e.tick)).toEqual(Array.from({ length: entries.length }, (_, i) => i + 1));
  expect(entries.length).toBeGreaterThanOrEqual(live.tick);
  expect(entries.flatMap((e) => e.input.joins.map((j) => j.name))).toEqual(["Ayşe", "Berk"]);

  // Played back with the real match, the lobby is the same as on the live server.
  const replay = replayFromNdjson(ndjson, {
    admin: noopAdmin,
    match: new RealMatchStep(new Match()),
    delivery: noopDelivery,
    hazards: noopHazards,
    m3: standStillM3,
    hooks: [],
  });
  const strip = (p: { disconnectTick: number }) => ({ ...p, disconnectTick: undefined });
  expect(replay.world.players.slice(0, 2).map(strip)).toEqual(live.players.slice(0, 2).map(strip));
});

it("tells the admin what happened, live and again for log_get", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, seed: 1, logDir: false, match: { countdownTicks: 1 } });
  onTestFinished(() => server.close());
  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  const phone = await TestLink.open(server.m2.port);
  onTestFinished(() => {
    panel.close();
    phone.close();
  });
  panel.send({ t: "snapshot_get" });
  await panel.next("snapshot");

  await phone.hello("key-a", server.m2.gameCode.value, "Ayşe");
  phone.send({ t: "join", team: 1 });
  await phone.next("joined");
  panel.send({ t: "cmd", id: 1, name: "param_set", args: { name: "game.bots", value: 0 } });
  panel.send({ t: "cmd", id: 2, name: "start", args: {} });
  await waitFor(() => (server.world.phase === "playing" ? true : undefined));

  const live = () => panel.messages.filter((m) => m.t === "event").map((m) => m.entry.message as string);
  await waitFor(() => (live().some((m) => m.includes("oyun")) ? true : undefined));
  expect(live()).toEqual(
    expect.arrayContaining([
      "Ayşe Yeşil takıma katıldı",
      "Parametre: game.bots = 0",
      "Admin oyunu başlattı",
      "Aşama: lobi → geri sayım",
      "Aşama: geri sayım → oyun",
    ]),
  );

  panel.send({ t: "log_get" });
  const all = await panel.next("log");
  expect(all.entries.map((e: { message: string }) => e.message)).toEqual(live());
  const cut = all.entries[2].time;
  panel.messages.length = 0;
  panel.send({ t: "log_get", since: cut });
  const later = await panel.next("log");
  expect(later.entries.every((e: { time: number }) => e.time > cut)).toBe(true);
});
