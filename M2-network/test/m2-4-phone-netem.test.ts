// M2-4 network emulator on the phone links (I8, #163).
// Each phone link has an up and a down queue that follow `net.<p>.<up|down>.*` of its
// player number. Loss is used only on `control` (up) and `state` (down); the other
// messages are only delayed (contracts/messages.md, "Which messages may be lost").
import { encode } from "@msgpack/msgpack";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NetemSettings } from "../src/netem/netem.js";
import { startM2Server, type M2Server } from "../src/server.js";
import { RecordingM1, TestLink, waitFor } from "./helpers.js";

const DELAY = 120;
/** Timers may fire a little early on a busy machine; the delay must still be clearly there. */
const AT_LEAST = DELAY - 15;

let server: M2Server;
let netem: NetemSettings;
let arrived: Array<{ player: number | undefined; t: unknown; at: number }>;
let links: TestLink[] = [];

async function phone(key: string): Promise<TestLink> {
  const l = await TestLink.open(server.port);
  links.push(l);
  await l.hello(key, server.gameCode.value);
  return l;
}

/** Time until a message of type `t` from this player reaches M2-2 (onMessage). */
async function upTime(l: TestLink, player: number, msg: { t: string }): Promise<number> {
  const start = performance.now();
  const before = arrived.length;
  l.send(msg);
  const got = await waitFor(() => arrived.slice(before).find((a) => a.player === player && a.t === msg.t));
  return got.at - start;
}

/** Time until the phone gets a message that the server sends now. */
async function downTime(l: TestLink, connId: number, t: string): Promise<number> {
  const start = performance.now();
  const before = l.messages.length;
  server.send(connId, { t });
  await waitFor(() => l.messages.slice(before).find((m) => m.t === t));
  return performance.now() - start;
}

function connOf(player: number): number {
  return server.registry.playerConns().find((c) => c.playerNo === player)!.connId;
}

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), "m2-4-phone-netem-"));
  mkdirSync(join(dir, "models"));
  writeFileSync(join(dir, "city_plan.json"), "{}");
  arrived = [];
  netem = new NetemSettings();
  server = await startM2Server({
    port: 0,
    publicHost: "127.0.0.1",
    events: new RecordingM1(),
    paths: { modelsDir: join(dir, "models"), cityPlanFile: join(dir, "city_plan.json") },
    netem,
    onMessage: (session, msg) => arrived.push({ player: session.playerNo, t: (msg as { t?: unknown }).t, at: performance.now() }),
  });
});

afterEach(async () => {
  links.forEach((l) => l.close());
  links = [];
  await server.close();
});

describe("phone links without settings", () => {
  it("messages go at once, as before", async () => {
    const p = await phone("a");
    expect(await upTime(p, 0, { t: "find_me" })).toBeLessThan(AT_LEAST);
    expect(await downTime(p, connOf(0), "net")).toBeLessThan(AT_LEAST);
  });
});

describe("delay", () => {
  it("net.0.up.delay_ms delays what player 0 sends, and only that", async () => {
    const p0 = await phone("a");
    const p1 = await phone("b");
    expect(server.setParam("net.0.up.delay_ms", DELAY)).toBe(true);
    expect(await upTime(p0, 0, { t: "find_me" })).toBeGreaterThanOrEqual(AT_LEAST);
    expect(await upTime(p1, 1, { t: "find_me" })).toBeLessThan(AT_LEAST);
    // The way down is a queue of its own.
    expect(await downTime(p0, connOf(0), "net")).toBeLessThan(AT_LEAST);
  });

  it("net.0.down.delay_ms delays what the server sends to player 0", async () => {
    const p0 = await phone("a");
    server.setParam("net.0.down.delay_ms", DELAY);
    expect(await downTime(p0, connOf(0), "net")).toBeGreaterThanOrEqual(AT_LEAST);
    expect(await upTime(p0, 0, { t: "find_me" })).toBeLessThan(AT_LEAST);
  });

  it("the game state sent as ready bytes (M2-3) is delayed too", async () => {
    const p0 = await phone("a");
    server.setParam("net.0.down.delay_ms", DELAY);
    const start = performance.now();
    server.sendRaw(connOf(0), encode({ t: "state", tick: 1 }));
    await p0.next("state");
    expect(performance.now() - start).toBeGreaterThanOrEqual(AT_LEAST);
  });

  it("with jitter the messages still come in the order they were sent (WebSocket)", async () => {
    const p0 = await phone("a");
    server.setParam("net.0.down.delay_ms", 40);
    server.setParam("net.0.down.jitter_ms", 35);
    const conn = connOf(0);
    for (let tick = 1; tick <= 30; tick++) server.send(conn, { t: "state", tick });
    await waitFor(() => (p0.messages.filter((m) => m.t === "state").length === 30 ? true : undefined));
    expect(p0.messages.filter((m) => m.t === "state").map((m) => m.tick)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });

  it("a player that comes back on a new link keeps the delay of its number", async () => {
    const first = await phone("a");
    server.answerJoin({ playerKey: "a", ok: true, team: 0 }); // with a team the place is kept
    server.setParam("net.0.up.delay_ms", DELAY);
    first.close();
    await waitFor(() => (server.registry.playerConns().length === 0 ? true : undefined));
    const again = await phone("a");
    expect(again.messages.find((m) => m.t === "welcome")).toMatchObject({ player: 0, returning: true });
    expect(await upTime(again, 0, { t: "find_me" })).toBeGreaterThanOrEqual(AT_LEAST);
  });

  it("the admin link is never delayed", async () => {
    server.setParam("net.0.down.delay_ms", DELAY);
    server.setParam("net.0.up.delay_ms", DELAY);
    const admin = await TestLink.open(server.port, "/ws/admin");
    links.push(admin);
    const conn = server.registry.adminConn!;
    const start = performance.now();
    server.send(conn, { t: "net" });
    await admin.next("net");
    expect(performance.now() - start).toBeLessThan(AT_LEAST);
  });
});

describe("loss", () => {
  it("100 % up loss drops controls, but find_me still arrives", async () => {
    const p0 = await phone("a");
    server.setParam("net.0.up.loss_pct", 100);
    for (let seq = 1; seq <= 10; seq++) p0.send({ t: "control", seq, throttle: 1, brake: 0, steer: 0 });
    p0.send({ t: "find_me" });
    await waitFor(() => arrived.find((a) => a.t === "find_me"));
    expect(arrived.filter((a) => a.t === "control")).toHaveLength(0);
  });

  it("100 % down loss drops game states, but other messages still arrive", async () => {
    const p0 = await phone("a");
    server.setParam("net.0.down.loss_pct", 100);
    const conn = connOf(0);
    server.sendRaw(conn, encode({ t: "state", tick: 1 }));
    server.send(conn, { t: "state", tick: 2 });
    server.send(conn, { t: "net" });
    await p0.next("net");
    expect(p0.messages.filter((m) => m.t === "state")).toHaveLength(0);
  });

  it("the welcome after a hello is never lost", async () => {
    server.setParam("net.0.down.loss_pct", 100);
    const p0 = await phone("a");
    expect(p0.messages.find((m) => m.t === "welcome")).toMatchObject({ player: 0 });
  });
});

describe("setParam", () => {
  it("takes the network queue values of M2 and nothing else", () => {
    expect(server.setParam("net.7.down.jitter_ms", 10)).toBe(true);
    expect(netem.get(7, "down")).toEqual({ delayMs: 0, jitterMs: 10, lossPct: 0 });
    expect(server.setParam("net.8.down.delay_ms", 10)).toBe(false);
    expect(server.setParam("net.0.fps_limit", 30)).toBe(false);
    expect(server.setParam("game.penalty_s", 3)).toBe(false);
  });
});
