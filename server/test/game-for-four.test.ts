// A game for 4 (one place in each team): two people, two bots, and four places that nobody has.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { DEFAULT_PATHS } from "../../M2-network/src/server.js";
import { startGameServer } from "../src/game-server.js";

const { stores } = JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8")) as { stores: { team: number; pickup: { x: number; z: number } }[] };

it("everybody starts at the own store, also in the countdown and in the next game", async ({ onTestFinished }) => {
  const server = await startGameServer({
    port: 0, publicHost: "127.0.0.1", seed: 7, run: false, logDir: false, match: { countdownTicks: 5 },
  });
  onTestFinished(() => server.close());
  const links: TestLink[] = [];
  onTestFinished(() => links.forEach((l) => l.close()));
  const open = async (path?: string) => {
    const l = await TestLink.open(server.m2.port, path);
    links.push(l);
    return l;
  };
  const tickUntil = (ok: () => boolean) => waitFor(() => (ok() ? true : (server.tick(), undefined)));
  const panel = await open("/ws/admin");
  let id = 0;
  const cmd = async (name: string, args: Record<string, unknown> = {}) => {
    const n = ++id;
    panel.send({ t: "cmd", id: n, name, args });
    await tickUntil(() => panel.messages.some((m) => m.t === "reply" && m.id === n && m.ok));
  };
  const join = async (key: string, team: number) => {
    const l = await open();
    await l.hello(key, server.m2.gameCode.value);
    l.send({ t: "join", team });
    await tickUntil(() => server.match.roster.some((p) => p.playerKey === key && p.team === team));
    return l;
  };
  const allAtTheirStores = () => {
    expect(server.match.roster.map((p) => p.team).sort()).toEqual([0, 1, 2, 3]);
    for (const p of server.match.roster) {
      const pose = server.world.poses[p.playerNo]!;
      const store = stores.find((s) => s.team === p.team)!.pickup;
      expect(Math.hypot(pose.x - store.x, pose.z - store.z), `player ${p.playerNo} of team ${p.team}`).toBeLessThan(1);
    }
  };

  await cmd("param_set", { name: "game.team_size", value: 1 });
  await join("blue", 0);
  const purple = await join("purple", 2);
  await cmd("start");
  expect(server.world.phase).toBe("countdown");
  allAtTheirStores();
  await tickUntil(() => server.world.phase === "playing");
  allAtTheirStores();
  for (let i = 0; i < 300; i++) server.tick();
  const bot = server.match.roster.find((p) => !p.human)!;
  const store = stores.find((s) => s.team === bot.team)!.pickup;
  expect(Math.hypot(server.world.poses[bot.playerNo]!.x - store.x, server.world.poses[bot.playerNo]!.z - store.z)).toBeGreaterThan(20);

  // The next game: nobody waits where the last game ended, and a new team means a new store.
  await cmd("end");
  await cmd("reset");
  purple.send({ t: "join", team: 3 });
  await tickUntil(() => server.match.roster.some((p) => p.playerKey === "purple" && p.team === 3));
  await cmd("start");
  expect(server.world.phase).toBe("countdown");
  allAtTheirStores();
});

it("an empty place does not fall in an earthquake of the whole city", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, publicHost: "127.0.0.1", seed: 7, run: false, logDir: false, match: { countdownTicks: 1 } });
  onTestFinished(() => server.close());
  server.match.setPerTeam(1);
  expect(server.match.start(8).ok).toBe(true);
  for (let i = 0; i < 5; i++) server.tick();
  const { hazards } = server.admin;
  expect(hazards.control.quake(9, -1).ok).toBe(true);
  const fallen = new Set<number>();
  for (let i = 0; i < 300; i++) {
    server.tick();
    server.world.penaltyTicks.forEach((t, no) => t > 0 && fallen.add(no));
  }
  expect([...fallen].sort()).toEqual(server.match.roster.map((p) => p.playerNo));
});
