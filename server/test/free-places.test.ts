// Places of phones that left: M1 and M2 free them together, so new phones can join.
import { afterEach, beforeEach, expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer, type GameServer } from "../src/game-server.js";
import { gameForEight } from "./game-size.js";

const WAIT = 30; // ticks a lost player is waited for (30 s in the real game)
let server: GameServer;
let links: TestLink[] = [];
let id = 0;

beforeEach(async () => {
  server = await startGameServer({
    port: 0, publicHost: "127.0.0.1", seed: 3, run: false, logDir: false,
    match: { countdownTicks: 3, lostWaitTicks: WAIT },
  });
  gameForEight(server);
});

afterEach(async () => {
  links.forEach((l) => l.close());
  links = [];
  await server.close();
});

const tickUntil = (ok: () => boolean) => waitFor(() => (ok() ? true : (server.tick(), undefined)));
const keys = () => server.match.roster.filter((p) => p.human).map((p) => p.playerKey);

async function open(path?: string): Promise<TestLink> {
  const l = await TestLink.open(server.m2.port, path);
  links.push(l);
  return l;
}

async function join(key: string, team: number): Promise<TestLink> {
  const l = await open();
  expect((await l.hello(key, server.m2.gameCode.value)).t).toBe("welcome");
  l.send({ t: "join", team });
  await tickUntil(() => l.messages.some((m) => m.t === "joined"));
  return l;
}

/** Closes the link and waits until M2 has seen it. */
async function leave(l: TestLink): Promise<void> {
  const open = server.m2.registry.playerConns().length;
  l.close();
  await waitFor(() => (server.m2.registry.playerConns().length < open ? true : undefined));
}

async function cmd(panel: TestLink, name: string): Promise<void> {
  const n = ++id;
  panel.send({ t: "cmd", id: n, name, args: {} });
  await tickUntil(() => panel.messages.some((m) => m.t === "reply" && m.id === n && m.ok));
}

it("eight phones that leave the lobby do not keep the ninth out", async () => {
  for (let i = 0; i < 8; i++) {
    const l = i % 2 ? await open() : await join(`k${i}`, i / 2);
    if (i % 2) await l.hello(`k${i}`, server.m2.gameCode.value); // never chose a team
    await leave(l);
  }
  for (let i = 0; i <= WAIT; i++) server.tick();
  expect(server.match.roster).toEqual([]);
  expect(server.m2.registry.players()).toEqual([]);
  await join("new", 0);
  expect(server.match.roster).toMatchObject([{ playerKey: "new", playerNo: 0 }]);
});

it("in the game the place is kept; after reset the team is open for new phones", async () => {
  const panel = await open("/ws/admin");
  await join("stays", 0);
  const a = await join("a", 1);
  const b = await join("b", 1);
  await cmd(panel, "start");
  await tickUntil(() => server.world.phase === "playing");
  await leave(a);
  await leave(b);
  for (let i = 0; i < 3 * WAIT; i++) server.tick(); // a bot drives
  expect(keys()).toEqual(["stays", "a", "b"]);
  const again = await open();
  expect(await again.hello("a", server.m2.gameCode.value)).toMatchObject({ t: "welcome", player: 1, returning: true });
  await tickUntil(() => server.match.roster[1]!.connected);

  await cmd(panel, "end");
  await cmd(panel, "reset");
  server.tick();
  expect(keys()).toEqual(["stays", "a"]);
  expect(server.m2.registry.players().map((p) => p.playerKey)).toEqual(["stays", "a"]);
  await join("c", 1);
  expect(keys()).toEqual(["stays", "a", "c"]);
});

it("a phone that comes back too late joins again as a new one", async () => {
  await leave(await join("late", 2));
  for (let i = 0; i <= WAIT; i++) server.tick();
  const l = await open();
  expect(await l.hello("late", server.m2.gameCode.value)).toMatchObject({ t: "welcome", returning: false });
  l.send({ t: "join", team: 2 });
  await tickUntil(() => l.messages.some((m) => m.t === "joined"));
  expect(server.match.roster).toMatchObject([{ playerKey: "late", team: 2, connected: true }]);
});
