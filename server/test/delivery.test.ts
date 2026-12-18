// I6 (#161): a delivery from end to end on the real server. M3 is a stand-in that puts the
// motorcycle where the test wants it; everything else is the real M1 and M2.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { M3Proxy } from "../../M1-game-server/src/loop/tick.js";
import type { Pose } from "../../M1-game-server/src/loop/types.js";
import { defaultPose, MAX_PLAYERS } from "../../M1-game-server/src/state/world.js";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { DEFAULT_PATHS } from "../../M2-network/src/server.js";
import { startGameServer } from "../src/game-server.js";

const plan = JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8"));

it("a phone picks up a package, delivers it, and the team, the phone and the panel see the points", async ({ onTestFinished }) => {
  const poses: Pose[] = Array.from({ length: MAX_PLAYERS }, () => defaultPose());
  const m3: M3Proxy = {
    traffic: () => ({ npcCars: [], botControls: [], travelTimes: [], trafficMetrics: { npcCount: 0, meanNpcSpeed: 0, botRouteChanges: 0 } }),
    physics: () => ({ poses: poses.map((p) => ({ ...p })), collisions: [], falls: [] }),
  };
  const server = await startGameServer({ port: 0, logDir: false, seed: 5, m3, match: { countdownTicks: 1 } });
  onTestFinished(() => server.close());
  const phone = await TestLink.open(server.m2.port);
  const panel = await TestLink.open(server.m2.port, "/ws/admin");
  onTestFinished(() => {
    phone.close();
    panel.close();
  });
  await phone.hello("key-a", server.m2.gameCode.value, "Ayşe");
  phone.send({ t: "join", team: 1 });
  await phone.next("joined");
  const no = server.match.roster[0]!.playerNo;
  panel.send({ t: "cmd", id: 1, name: "param_set", args: { name: "game.bots", value: 0 } });
  panel.send({ t: "cmd", id: 2, name: "start", args: {} });
  await waitFor(() => (server.world.phase === "playing" ? true : undefined));

  const store = plan.stores[1].pickup;
  poses[no] = { ...poses[no]!, x: store.x, z: store.z };
  const carrying = await waitFor(() => phone.messages.find((m) => m.s?.players?.[no]?.delivery?.hasPackage));
  const target = carrying.s.players[no].delivery.compassTarget;
  const points = carrying.s.players[no].delivery.targetPoints;
  expect(points).toBeGreaterThan(0);
  // The board shows the delivery point of the player.
  expect(server.world.deliveries[no]!.targetPoint).toBeGreaterThanOrEqual(0);

  poses[no] = { ...poses[no]!, x: target.x, z: target.z };
  await waitFor(() => phone.messages.find((m) => m.s?.scores?.[1]?.score === points));
  expect(server.world.deliveries[no]!.hasPackage).toBe(false);

  const metric = (name: string) =>
    panel.messages.filter((m) => m.t === "metrics").flatMap((m) => m.samples).find((s: { name: string }) => s.name === name);
  const time = await waitFor(() => metric("delivery.time_s"));
  expect(time.value).toBeGreaterThan(0);
  expect(metric("delivery.distance_m").value).toBeCloseTo(Math.hypot(target.x - store.x, target.z - store.z));
  await waitFor(() => (metric(`score.1`)?.value === points ? true : undefined));
});
