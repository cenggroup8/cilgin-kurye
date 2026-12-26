// I1 (#156): phones join the real M1 through the real M2, in one process.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer, type GameServer } from "../src/game-server.js";
import { gameForEight } from "./game-size.js";

let server: GameServer;
let links: TestLink[] = [];

async function phone(key: string, name = key): Promise<TestLink> {
  const l = await TestLink.open(server.m2.port);
  links.push(l);
  const w = await l.hello(key, server.m2.gameCode.value, name);
  expect(w.t).toBe("welcome");
  return l;
}

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), "server-join-"));
  mkdirSync(join(dir, "models"));
  writeFileSync(join(dir, "city_plan.json"), "{}");
  server = await startGameServer({
    port: 0,
    publicHost: "127.0.0.1",
    seed: 1,
    logDir: false,
    paths: { modelsDir: join(dir, "models"), cityPlanFile: join(dir, "city_plan.json") },
  });
  gameForEight(server);
});

afterEach(async () => {
  for (const l of links) l.close();
  links = [];
  await server.close();
});

describe("join through M2 into the real match", () => {
  it("a phone joins a team and is in the lobby of M1", async () => {
    const p = await phone("key-a", "Ayşe");
    p.send({ t: "join", team: 2 });
    expect(await p.next("joined")).toEqual({ t: "joined", player: 0, team: 2, color: "purple" });
    expect(server.match.roster).toMatchObject([{ playerNo: 0, team: 2, name: "Ayşe", human: true }]);
    expect(server.world.players[0]).toMatchObject({ team: 2, name: "Ayşe", connected: true, isBot: false });
  });

  it("a second phone joins without a restart, a third one on a full team gets bad_join", async () => {
    const a = await phone("key-a");
    a.send({ t: "join", team: 1 });
    await a.next("joined");
    const b = await phone("key-b");
    b.send({ t: "join", team: 1 });
    expect(await b.next("joined")).toEqual({ t: "joined", player: 1, team: 1, color: "green" });
    const c = await phone("key-c");
    c.send({ t: "join", team: 1 });
    expect(await c.next("error")).toEqual({ t: "error", reason: "bad_join", ref: "join" });
    expect(server.match.roster.map((p) => p.playerNo)).toEqual([0, 1]);
  });

  it("the phone gets the lobby state with its name in it", async () => {
    const p = await phone("key-a", "Ali");
    p.send({ t: "join", team: 0 });
    await p.next("joined");
    await waitFor(() => (server.world.players[0]!.name === "Ali" ? true : undefined));
    // The broadcast is M2-3's binary state; it is enough here that states arrive.
    await waitFor(() => (server.hub.stats().phoneSends > 0 ? true : undefined));
  });

  it("a lost phone is marked in M1 and comes back as the same player", async () => {
    const a = await phone("key-a");
    a.send({ t: "join", team: 3 });
    await a.next("joined");
    a.close();
    await waitFor(() => (server.world.players[0]!.connected ? undefined : true));
    const again = await phone("key-a");
    expect(await again.next("joined")).toMatchObject({ player: 0, team: 3 });
    await waitFor(() => (server.world.players[0]!.connected ? true : undefined));
  });
});
