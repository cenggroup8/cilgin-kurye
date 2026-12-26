// Acceptance test for I5 (#160): bots in the real game.
// The real game server, the real M3, one real phone link (it stands still) and 7 bots that fill the teams.
// A full game of game.duration runs to the end; every bot picks up and delivers packages.
import { afterEach, describe, expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer, type GameServer } from "../src/game-server.js";
import { gameForEight } from "./game-size.js";

let server: GameServer | null = null;
let links: TestLink[] = [];

afterEach(async () => {
  for (const l of links) l.close();
  links = [];
  await server?.close();
  server = null;
});

describe("bots in a full game (#160)", () => {
  it("1 phone + 7 bots: the game runs to the end and every bot delivers", async () => {
    server = await startGameServer({ port: 0, seed: 1, run: false, match: { countdownTicks: 1 } });
    gameForEight(server);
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
    panel.send({ t: "cmd", id: 1, name: "start", args: {} });
    const reply = (await waitFor(() => {
      s.tick();
      return panel.messages.find((m) => m.t === "reply" && m.id === 1);
    })) as { ok: boolean; error?: string };
    expect(reply.ok, reply.error).toBe(true);
    for (let i = 0; i < 20 && s.world.phase !== "playing"; i++) s.tick();
    expect(s.world.phase).toBe("playing");

    const roster = s.match.roster;
    expect(roster.length).toBe(8);
    const bots = roster.filter((r) => r.botControlled);
    expect(bots.length).toBe(7);

    const w = s.world;
    const delivered = new Map<number, number>();
    const carrying = new Map<number, boolean>();
    const longestStand = new Map<number, number>();
    const stand = new Map<number, number>();
    for (const r of roster) {
      delivered.set(r.playerNo, 0);
      carrying.set(r.playerNo, w.deliveries[r.playerNo]!.hasPackage);
      longestStand.set(r.playerNo, 0);
      stand.set(r.playerNo, 0);
    }

    // At most 6 minutes of ticks: the game must end by itself before that.
    for (let t = 0; t < 6 * 60 * 30 && w.phase === "playing"; t++) {
      s.tick();
      if (t % 300 === 0) {
        phone.messages.length = 0;
        panel.messages.length = 0;
      }
      for (const r of bots) {
        const has = w.deliveries[r.playerNo]!.hasPackage;
        if (carrying.get(r.playerNo) && !has) delivered.set(r.playerNo, delivered.get(r.playerNo)! + 1);
        carrying.set(r.playerNo, has);
        const p = w.poses[r.playerNo]!;
        const n = Math.abs(p.speed) < 0.3 || p.fallen ? stand.get(r.playerNo)! + 1 : 0;
        stand.set(r.playerNo, n);
        longestStand.set(r.playerNo, Math.max(longestStand.get(r.playerNo)!, n));
      }
    }

    expect(w.phase).toBe("ended");
    const report = bots.map((r) => `p${r.playerNo}: ${delivered.get(r.playerNo)} delivered, longest stand ${(longestStand.get(r.playerNo)! / 30).toFixed(1)} s`).join("; ");
    console.log(`game time ${(w.gameTimeTicks / 30).toFixed(0)} s; ${report}`);
    for (const r of bots) {
      expect(delivered.get(r.playerNo)!, report).toBeGreaterThanOrEqual(1);
      // No bot stands still for most of the game.
      expect(longestStand.get(r.playerNo)! / 30, report).toBeLessThan(60);
    }
    const total = [...delivered.values()].reduce((a, b) => a + b, 0);
    expect(total, report).toBeGreaterThanOrEqual(7 * 2);
    // The scores of the teams count the deliveries.
    expect(w.scores.reduce((a, sc) => a + sc.score, 0)).toBeGreaterThan(0);
  }, 600_000);
});
