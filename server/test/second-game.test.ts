// A phone that is new in the second game gets a number that a bot used in the first one.
import { expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer } from "../src/game-server.js";
import { gameForEight } from "./game-size.js";

it("a phone that is new in the second game drives from its first control", async ({ onTestFinished }) => {
  const server = await startGameServer({
    port: 0, publicHost: "127.0.0.1", seed: 7, run: false, logDir: false, match: { countdownTicks: 3 },
  });
  gameForEight(server);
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
  const cmd = async (name: string) => {
    const n = ++id;
    panel.send({ t: "cmd", id: n, name, args: {} });
    await tickUntil(() => panel.messages.some((m) => m.t === "reply" && m.id === n && m.ok));
  };
  const join = async (key: string, team: number) => {
    const l = await open();
    const { player } = await l.hello(key, server.m2.gameCode.value);
    l.send({ t: "join", team });
    await tickUntil(() => server.match.roster.some((p) => p.playerKey === key));
    return { link: l, player: player as number };
  };

  await join("first", 0);
  await cmd("start");
  for (let i = 0; i < 300; i++) server.tick();
  expect(server.match.roster.find((p) => p.playerNo === 1)).toMatchObject({ human: false });
  expect(server.world.controls[1]!.seq).toBeGreaterThan(200); // the bot's numbers

  await cmd("end");
  await cmd("reset");
  const second = await join("second", 1);
  expect(second.player).toBe(1);
  await cmd("start");
  await tickUntil(() => server.world.phase === "playing");
  second.link.send({ t: "control", seq: 1, throttle: 1, brake: 0, steer: 0 });
  await waitFor(() => (server.queue.size > 0 ? true : undefined));
  server.tick();
  expect(server.world.controls[1]).toMatchObject({ seq: 1, throttle: 1 });
});
