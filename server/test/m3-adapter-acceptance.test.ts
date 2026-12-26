// Acceptance tests for I3 (#158): the real game server, the real M3, a real phone link and a real admin link.
//  a) the four motorcycles start looking at the road, not at the wall of their block
//  b) the admin changes the top speed and the motorcycle really goes faster
//  c) every parameter of M3 is accepted by the admin
//  d) hitting a building makes the motorcycle fall and starts the penalty
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { DEFAULT_PATHS } from "../../M2-network/src/server.js";
import { startGameServer, type GameServer } from "../src/game-server.js";
import { gameForEight } from "./game-size.js";

type Pt = [number, number];
interface Plan {
  world: { size_m: number };
  stores: { team: number; pickup: { x: number; z: number } }[];
  buildings: { footprint: Pt[] }[];
}
const plan = JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8")) as Plan;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Distance along the ray (x, z) + t (dx, dz) to the first building edge, or null. */
function rayToBuilding(x: number, z: number, dx: number, dz: number): number | null {
  let best: number | null = null;
  for (const b of plan.buildings) {
    const poly = b.footprint;
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i]!;
      const [x2, z2] = poly[(i + 1) % poly.length]!;
      const ex = x2 - x1;
      const ez = z2 - z1;
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((x1 - x) * ez - (z1 - z) * ex) / den;
      const u = ((x1 - x) * dz - (z1 - z) * dx) / den;
      if (t > 1e-6 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
    }
  }
  return best;
}

/** Smallest difference between two headings in degrees, 0..180. */
function angleBetween(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

let server: GameServer | null = null;
let links: TestLink[] = [];

afterEach(async () => {
  for (const l of links) l.close();
  links = [];
  await server?.close();
  server = null;
});

/** One running game with one phone and one admin. The loop is stepped by hand. */
async function boot(teams: number[]) {
  server = await startGameServer({ port: 0, seed: 1, run: false, match: { countdownTicks: 1 } });
  gameForEight(server);
  const s = server;
  const phones: TestLink[] = [];
  for (const [i, team] of teams.entries()) {
    const p = await TestLink.open(s.m2.port);
    links.push(p);
    await p.hello(`key-${i}`, s.m2.gameCode.value, `P${i}`);
    p.send({ t: "join", team });
    // The loop is stepped by hand: tick until M1 has answered the join.
    await waitFor(() => {
      s.tick();
      return p.messages.find((m) => m.t === "joined");
    });
    phones.push(p);
  }
  const panel = await TestLink.open(s.m2.port, "/ws/admin");
  links.push(panel);
  panel.send({ t: "snapshot_get" });
  await panel.next("snapshot");

  let id = 0;
  const command = async (name: string, args: Record<string, unknown> = {}) => {
    const mine = ++id;
    panel.send({ t: "cmd", id: mine, name, args });
    const reply = await waitFor(() => {
      s.tick();
      return panel.messages.find((m) => m.t === "reply" && m.id === mine);
    });
    return reply as { ok: boolean; error?: string };
  };
  let seq = 0;
  const control = async (phone: TestLink, throttle: number, steer: number) => {
    phone.send({ t: "control", seq: ++seq, throttle, brake: 0, steer });
    await sleep(2);
  };
  const startGame = async () => {
    expect((await command("param_set", { name: "game.bots", value: 0 })).ok).toBe(true);
    expect((await command("start")).ok).toBe(true);
    for (let i = 0; i < 20 && s.world.phase !== "playing"; i++) s.tick();
    expect(s.world.phase).toBe("playing");
  };
  return { s, phones, panel, command, control, startGame };
}

describe("the four starts (a)", () => {
  it("each team's motorcycle looks along the road, with no building wall 25 m ahead (also the second player)", async () => {
    const g = await boot([0, 1, 2, 3, 0, 1, 2, 3]);
    await g.command("param_set", { name: "game.bots", value: 0 });
    expect((await g.command("start")).ok).toBe(true);
    for (let i = 0; i < 20 && g.s.world.phase !== "playing"; i++) g.s.tick();
    g.s.tick();
    const exit = (team: number) => (plan.stores[team]!.pickup.z < plan.world.size_m / 2 ? 0 : 180);
    for (const r of g.s.match.roster) {
      const pose = g.s.world.poses[r.playerNo]!;
      const want = exit(r.team);
      expect(angleBetween(pose.heading, want), `player ${r.playerNo} team ${r.team} heading ${pose.heading}`).toBeLessThanOrEqual(15);
      const rad = (pose.heading * Math.PI) / 180;
      const wall = rayToBuilding(pose.x, pose.z, Math.sin(rad), -Math.cos(rad));
      expect(wall === null || wall > 25, `player ${r.playerNo} wall ahead: ${wall}`).toBe(true);
      // Still inside its free corner (the second player is 5 m behind the first).
      const corner = plan.stores[r.team]!.pickup;
      expect(Math.abs(pose.x - corner.x)).toBeLessThan(1);
      expect(Math.abs(pose.z - corner.z)).toBeLessThanOrEqual(5.5);
    }
  });
});

/** A rider for team 0 (north west store): onto the road to the north, then east along the road. */
function eastRider(pose: { x: number; z: number; heading: number }): { throttle: number; steer: number } {
  // Aim at the road line z = 3: a slant of up to 45° while far from it, along the road once on it.
  const target = 90 - Math.max(-30, Math.min(45, (pose.z - 3) * 5));
  let err = target - pose.heading;
  while (err > 180) err -= 360;
  while (err < -180) err += 360;
  return { throttle: 1, steer: Math.max(-1, Math.min(1, err / 25)) };
}

async function ride(g: Awaited<ReturnType<typeof boot>>, ticks: number): Promise<{ peak: number; endX: number; falls: number }> {
  let peak = 0;
  let falls = 0;
  for (let t = 0; t < ticks; t++) {
    const pose = g.s.world.poses[0]!;
    if (t % 3 === 0) {
      const c = eastRider(pose);
      await g.control(g.phones[0]!, c.throttle, c.steer);
    }
    g.s.tick();
    peak = Math.max(peak, g.s.world.poses[0]!.speed);
    falls += g.s.world.lastFalls.filter((f) => f.player === 0).length;
    await sleep(1);
  }
  return { peak, endX: g.s.world.poses[0]!.x, falls };
}

describe("the top speed from the admin (b)", () => {
  it("physics.top_speed_mps 30 is accepted in the lobby and the motorcycle passes 15 m/s", async () => {
    const g = await boot([0]);
    expect((await g.command("param_set", { name: "physics.top_speed_mps", value: 30 })).ok).toBe(true);
    expect((await g.command("param_set", { name: "physics.npc_count", value: 0 })).ok).toBe(true);
    await g.startGame();
    const r = await ride(g, 300);
    expect(r.falls).toBe(0);
    expect(r.peak).toBeGreaterThan(15.5);
  }, 60_000);

  it("the same ride with a top speed of 15 never passes 15.05 m/s", async () => {
    const g = await boot([0]);
    expect((await g.command("param_set", { name: "physics.npc_count", value: 0 })).ok).toBe(true);
    expect((await g.command("param_set", { name: "physics.top_speed_mps", value: 15 })).ok).toBe(true);
    await g.startGame();
    const r = await ride(g, 300);
    expect(r.falls).toBe(0);
    expect(r.peak).toBeGreaterThan(10);
    expect(r.peak).toBeLessThanOrEqual(15.05);
  }, 60_000);
});

describe("every parameter of M3 (c)", () => {
  it("is accepted by the admin (value = start value)", async () => {
    const g = await boot([0]);
    const m3 = PARAMS.filter((p) => p.owner === "M3");
    expect(m3.length).toBe(19);
    for (const p of m3) {
      const reply = await g.command("param_set", { name: p.name, value: p.start });
      expect(reply, p.name).toMatchObject({ ok: true });
    }
  });
});

describe("a building hit (d)", () => {
  it("makes the motorcycle fall and starts the penalty of game.penalty_s", async () => {
    const g = await boot([0]);
    await g.startGame();
    let fall: { cause: string; impactSpeed: number } | undefined;
    let penalty = 0;
    let at = { x: 0, z: 0 };
    for (let t = 0; t < 600 && !fall; t++) {
      const pose = g.s.world.poses[0]!;
      if (t % 3 === 0) {
        // North onto the road, east to the first block, then a gentle right turn into it (a hard one would slow the rider down).
        const turnIn = pose.x > 40 && pose.z < 8;
        const c = turnIn ? { throttle: 1, steer: 0.35 } : eastRider(pose); // a light steer: the rider is not slowed and hits it fast
        await g.control(g.phones[0]!, c.throttle, c.steer);
      }
      g.s.tick();
      fall = g.s.world.lastFalls.find((f) => f.player === 0);
      if (fall) {
        penalty = g.s.world.penaltyTicks[0]!;
        at = { x: g.s.world.poses[0]!.x, z: g.s.world.poses[0]!.z };
      }
      await sleep(1);
    }
    expect(fall, "no fall in 600 ticks").toBeDefined();
    expect(fall!.cause).toBe("collision");
    expect(fall!.impactSpeed).toBeGreaterThanOrEqual(6);
    // It fell inside the city, in front of a building, not at the outer wall.
    expect(at.z).toBeGreaterThan(3);
    expect(penalty).toBeGreaterThan(0);
    expect(penalty).toBeLessThanOrEqual(3 * 30 + 1);
    expect(g.s.world.poses[0]!.fallen).toBe(true);
  }, 60_000);
});
