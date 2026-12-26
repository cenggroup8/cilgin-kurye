// I7 (#162): M1's game state goes through M2-3 to every phone at 30 Hz, and the panel gets
// the live metrics: M1's scores and the ping, jitter and frame rate of every phone.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer, type GameServer } from "../src/game-server.js";
import { gameForEight } from "./game-size.js";

let server: GameServer;
let links: TestLink[] = [];

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), "server-broadcast-"));
  mkdirSync(join(dir, "models"));
  writeFileSync(join(dir, "city_plan.json"), "{}");
  server = await startGameServer({
    port: 0,
    logDir: false,
    publicHost: "127.0.0.1",
    seed: 1,
    paths: { modelsDir: join(dir, "models"), cityPlanFile: join(dir, "city_plan.json") },
  });
  gameForEight(server);
});

afterEach(async () => {
  for (const l of links) l.close();
  links = [];
  await server.close();
});

async function open(path?: string): Promise<TestLink> {
  const l = await TestLink.open(server.m2.port, path);
  links.push(l);
  return l;
}

/** Eight phones, two on each team. */
async function eightPhones(): Promise<TestLink[]> {
  const phones: TestLink[] = [];
  for (let i = 0; i < 8; i++) {
    const p = await open();
    await p.hello(`key-${i}`, server.m2.gameCode.value, `P${i}`);
    p.send({ t: "join", team: i % 4 });
    await p.next("joined");
    phones.push(p);
  }
  return phones;
}

const states = (l: TestLink): number[] => l.messages.filter((m) => m.t === "state").map((m) => m.seq);

it("sends every tick's state to all 8 phones at 30 Hz, encoded once per tick", async () => {
  const phones = await eightPhones();
  const before = phones.map((p) => states(p).length);
  const ticksBefore = server.hub.stats().ticks;
  const sendsBefore = server.hub.stats().phoneSends;
  const start = performance.now();
  await new Promise((ok) => setTimeout(ok, 2000));
  const seconds = (performance.now() - start) / 1000;

  for (const [i, p] of phones.entries()) {
    const rate = (states(p).length - before[i]!) / seconds;
    expect(rate, `phone ${i}`).toBeGreaterThan(27);
    expect(rate, `phone ${i}`).toBeLessThan(33);
  }
  // Every phone got the same states, in order, with no gap.
  const last = Math.min(...phones.map((p) => Math.max(...states(p))));
  const window = (p: TestLink) => states(p).filter((s) => s > last - 40 && s <= last);
  for (const p of phones) expect(window(p)).toEqual(window(phones[0]!));
  expect(window(phones[0]!)).toEqual(Array.from({ length: 40 }, (_, k) => last - 39 + k));
  // One encoding per tick for all phones, one send per phone.
  const ticks = server.hub.stats().ticks - ticksBefore;
  const sends = server.hub.stats().phoneSends - sendsBefore;
  expect(Math.abs(sends - ticks * 8)).toBeLessThanOrEqual(16);
});

it("gives the panel the ping, jitter and frame rate of every phone with M1's metrics", async () => {
  const phones = await eightPhones();
  const panel = await open("/ws/admin");
  panel.send({ t: "snapshot_get" });
  await panel.next("snapshot");

  // The phones answer two ping rounds (the server pings twice per second).
  for (let round = 0; round < 2; round++) {
    for (const [i, p] of phones.entries()) {
      const answered = new Set(p.messages.filter((m) => m.t === "pong-sent").map((m) => m.id));
      const ping = await waitFor(() => p.messages.find((m) => m.t === "ping" && !answered.has(m.id)));
      p.messages.push({ t: "pong-sent", id: ping.id });
      p.send({ t: "pong", id: ping.id, ct: Date.now(), fps: 50 + i, last: Math.max(-1, ...states(p)) });
    }
  }

  const names = (m: { samples: { name: string }[] }) => new Set(m.samples.map((s) => s.name));
  // The network metrics come through M1 (v2.1 M2 5.3, M1 5.3): in the same message as M1's scores.
  const net = await waitFor(
    () => panel.messages.find((m) => m.t === "metrics" && names(m).has("net.7.ping_ms") && names(m).has("score.0")),
    3000,
  );
  for (let p = 0; p < 8; p++) {
    const ping = net.samples.find((s: { name: string }) => s.name === `net.${p}.ping_ms`);
    expect(ping.value).toBeGreaterThanOrEqual(0);
    expect(ping.value).toBeLessThan(1000);
    expect(net.samples).toContainEqual(expect.objectContaining({ name: `net.${p}.jitter_ms` }));
    expect(net.samples).toContainEqual(expect.objectContaining({ name: `net.${p}.fps`, value: 50 + p }));
  }
  // M1's metrics keep coming on the same feed.
  await waitFor(() => panel.messages.find((m) => m.t === "metrics" && names(m).has("score.0")), 3000);

  // A panel that opens later gets the network history in its snapshot.
  const later = await open("/ws/admin");
  later.send({ t: "snapshot_get" });
  const snapshot = await later.next("snapshot");
  expect(snapshot.metrics.map((s: { name: string }) => s.name)).toContain("net.0.ping_ms");
});
