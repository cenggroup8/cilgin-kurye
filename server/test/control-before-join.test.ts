// A phone gets its player number with the hello, before it has a team. When the game starts, a bot
// can ride with that number, so the phone must not reach the motorcycle.
import { expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer } from "../src/game-server.js";
import { gameForEight } from "./game-size.js";

it("a phone without a team cannot stop the bot that rides with its number", async ({ onTestFinished }) => {
  const server = await startGameServer({ port: 0, seed: 7, logDir: false, run: false, match: { countdownTicks: 1 } });
  gameForEight(server);
  onTestFinished(() => server.close());
  const link = async (key: string) => {
    const l = await TestLink.open(server.m2.port);
    onTestFinished(() => l.close());
    return { l, player: (await l.hello(key, server.m2.gameCode.value, key)).player as number };
  };
  /** Sends one message and runs a tick when the server has it, taken or refused. */
  const sent = async (l: TestLink, msg: { t: string; [k: string]: unknown }) => {
    await waitFor(() => (server.queue.size === 0 ? true : undefined));
    l.send(msg);
    await waitFor(() => (server.queue.size > 0 || l.messages.some((m) => m.t === "error" && m.ref === msg.t) ? true : undefined));
    server.tick();
  };
  const control = (seq: number, throttle: number, brake: number) => ({ t: "control", seq, throttle, brake, steer: 0 });

  const watcher = await link("watcher");
  const rider = await link("rider");
  await sent(rider.l, { t: "join", team: 1 });
  await rider.l.next("joined");
  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => panel.close());
  await sent(panel, { t: "cmd", id: 1, name: "start", args: {} });
  for (let i = 0; i < 5; i++) server.tick();
  expect(server.world.phase).toBe("playing");
  expect(server.match.roster.find((r) => r.playerNo === watcher.player)).toMatchObject({ human: false });

  await sent(watcher.l, control(Number.MAX_SAFE_INTEGER, 0, 1));
  expect(server.world.controls[watcher.player]!.seq).toBeLessThan(1000);
  expect(watcher.l.messages).toContainEqual({ t: "error", reason: "unexpected", ref: "control" });

  // The phone with a team drives, also right after a reload, without a new join.
  await sent(rider.l, control(1, 1, 0));
  expect(server.world.controls[rider.player]).toMatchObject({ seq: 1, throttle: 1 });
  const again = await link("rider");
  expect(again.player).toBe(rider.player);
  await sent(again.l, control(2, 0.5, 0));
  expect(server.world.controls[rider.player]).toMatchObject({ seq: 2, throttle: 0.5 });
});
