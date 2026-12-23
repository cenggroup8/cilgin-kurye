// Acceptance test for I4 (#159): NPC traffic in the real game.
// The real game server, the real M3, a real phone link and a real admin link.
//  a) the phone and the admin map get the NPC cars, the admin gets the traffic metrics
//  b) no car drives onto a road that an earthquake closed
//  c) a motorcycle that hits a car pushes it in the direction of the hit; the rider falls
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { ParamRegistry } from "../../M1-game-server/src/admin/params.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { createInitialWorld, defaultPose } from "../../M1-game-server/src/state/world.js";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { DEFAULT_PATHS } from "../../M2-network/src/server.js";
import { startGameServer, type GameServer } from "../src/game-server.js";
import { M3Adapter, type M3Plan } from "../src/m3-adapter.js";

interface Plan extends M3Plan {
  nodes: { id: number; x: number; z: number }[];
  segments: { id: number; a: number; b: number }[];
}
const plan = JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8")) as Plan;

/** Road under a place, or -1 in an intersection (its 12 m around a node). */
function roadAt(x: number, z: number): number {
  for (const s of plan.segments) {
    const a = plan.nodes[s.a]!;
    const b = plan.nodes[s.b]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const along = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / len;
    const across = Math.abs((x - a.x) * (b.z - a.z) - (z - a.z) * (b.x - a.x)) / len;
    if (along > 12 && along < len - 12 && across < 8) return s.id;
  }
  return -1;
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
async function boot(seed: number) {
  server = await startGameServer({ port: 0, seed, run: false, logDir: false, match: { countdownTicks: 1 } });
  const s = server;
  const phone = await TestLink.open(s.m2.port);
  links.push(phone);
  await phone.hello("key-0", s.m2.gameCode.value, "P0");
  phone.send({ t: "join", team: 0 });
  await waitFor(() => {
    s.tick();
    return phone.messages.find((m) => m.t === "joined");
  });
  const panel = await TestLink.open(s.m2.port, "/ws/admin");
  links.push(panel);
  panel.send({ t: "snapshot_get" });
  await panel.next("snapshot");
  let id = 0;
  const command = async (name: string, args: Record<string, unknown> = {}) => {
    const mine = ++id;
    panel.send({ t: "cmd", id: mine, name, args });
    const reply = (await waitFor(() => {
      s.tick();
      return panel.messages.find((m) => m.t === "reply" && m.id === mine);
    })) as { ok: boolean; error?: string };
    expect(reply.ok, `${name}: ${reply.error}`).toBe(true);
  };
  await command("param_set", { name: "game.bots", value: 0 });
  await command("param_set", { name: "physics.npc_count", value: 60 });
  await command("start");
  for (let i = 0; i < 20 && s.world.phase !== "playing"; i++) s.tick();
  expect(s.world.phase).toBe("playing");
  return { s, phone, panel, command };
}

describe("NPC traffic in the real game (#159)", () => {
  it("the phone and the admin see the cars, and the admin gets the traffic metrics", async () => {
    const { s, phone, panel } = await boot(1);
    for (let i = 0; i < 10 * 30; i++) s.tick();
    phone.messages.length = 0;
    panel.messages.length = 0;
    const seen = await waitFor(() => {
      s.tick();
      const onPhone = phone.messages.find((m) => m.t === "state");
      const onPanel = panel.messages.find((m) => m.t === "state");
      const metrics = panel.messages.find((m) => m.t === "metrics" && JSON.stringify(m).includes("traffic.car_count"));
      return onPhone && onPanel && metrics ? { onPhone, onPanel, metrics } : undefined;
    });
    expect(s.world.npcCars.length).toBeGreaterThan(50);
    const ids = s.world.npcCars.map((c) => c.id).sort((x, y) => x - y);
    const idsIn = (m: unknown) => {
      let found: number[] = [];
      JSON.stringify(m, (key, v: unknown) => {
        if (key === "npcCars" && Array.isArray(v)) found = v.map((c: { id: number }) => c.id).sort((x, y) => x - y);
        return v;
      });
      return found;
    };
    expect(idsIn(seen.onPhone)).toEqual(ids);
    expect(idsIn(seen.onPanel)).toEqual(ids);
    const samples = (seen.metrics as unknown as { samples: { name: string; value: number }[] }).samples;
    const value = (name: string) => samples.find((x) => x.name === name)?.value;
    expect(value("traffic.car_count")).toBeGreaterThan(50);
    expect(value("traffic.npc_speed_mps")).toBeGreaterThan(1);
  }, 60_000);

  it("no car drives onto a road that an earthquake closed", async () => {
    let closedRoads = 0;
    let watched = 0;
    for (const seed of [1, 2, 3]) {
      const { s, command } = await boot(seed);
      for (let i = 0; i < 10 * 30; i++) s.tick();
      await command("quake", { mag: 10, zone: -1 });
      const closedAt = new Map<number, number>();
      const last = new Map<number, number>(); // the road each car was on the last time
      for (let i = 0; i < 25 * 30; i++) {
        s.tick();
        const closed = new Set(s.world.obstacles.filter((o) => o.type === "road_work" && o.source === "quake").map((o) => o.segment));
        for (const road of closedAt.keys()) if (!closed.has(road)) closedAt.delete(road);
        for (const road of closed) if (!closedAt.has(road)) closedAt.set(road, i), closedRoads++;
        for (const c of s.world.npcCars) {
          const road = roadAt(c.x, c.z);
          const since = closedAt.get(road);
          // A car in the crossing, or too close to stop, may still come in (M3 closedRoad.test.ts).
          if (since !== undefined && i - since > 150) {
            watched++;
            expect(last.get(c.id) ?? road, `seed ${seed}: car ${c.id} drove onto closed road ${road}`).toBe(road);
          }
          if (road >= 0) last.set(c.id, road);
        }
      }
      for (const l of links) l.close();
      links = [];
      await server?.close();
      server = null;
    }
    expect(closedRoads).toBeGreaterThan(5);
    console.log(`${closedRoads} roads closed by earthquakes, ${watched} car positions checked on them`);
  }, 120_000);

  it("a motorcycle that hits a car pushes it in the direction of the hit, and the rider falls", () => {
    const world = createInitialWorld();
    const m3 = new M3Adapter({
      plan,
      roster: () => [{ playerNo: 0, team: 0, botControlled: false }],
      world: () => world,
      params: new ParamRegistry(PARAMS),
      seed: 5,
    });
    const step = (tick: number) => {
      const t = m3.traffic({ tick, controls: world.controls, obstacles: [], poses: Array.from({ length: 8 }, () => defaultPose()) } as never);
      const p = m3.physics({ tick, controls: world.controls, obstacles: [], quake: null, falls: [], standUp: [] } as never);
      return { cars: t.npcCars, falls: p.falls, collisions: p.collisions };
    };
    let out = step(1);
    for (let i = 2; i < 300; i++) out = step(i);
    // A car on a west–east road, well away from the crossings.
    const car = out.cars.find((c) => roadAt(c.x, c.z) >= 0 && roadAt(c.x, c.z) < 30 && c.speed > 3)!;
    // The motorcycle comes from the north straight at its side, 12 m/s (M3: x east, y north).
    const bike = m3.physicsState.bikes.get(0)!;
    bike.x = car.x;
    bike.y = -car.z + 2.4;
    bike.heading = -Math.PI / 2;
    bike.speed = 12;
    out = step(300);
    for (let i = 301; i < 330 && !out.falls.length; i++) out = step(i);
    expect(out.collisions.some((c) => c.withWhat === "npc")).toBe(true);
    expect(out.falls).toHaveLength(1);
    const at = out.cars.find((c) => c.id === car.id)!;
    for (let i = 330; i < 350; i++) out = step(i);
    const after = out.cars.find((c) => c.id === car.id)!;
    // Pushed to the south (z grows), about 0.1 m per m/s of the hit, and hardly sideways.
    expect(after.z - at.z).toBeGreaterThan(0.6);
    expect(after.z - at.z).toBeLessThan(1.6);
    expect(Math.abs(after.x - at.x)).toBeLessThan(0.8);
    expect(after.speed).toBe(0);
  });
});
