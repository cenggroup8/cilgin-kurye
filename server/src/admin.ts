import { readFileSync } from "node:fs";
import { AdminHandler } from "../../M1-game-server/src/admin/admin.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { ParamRegistry } from "../../M1-game-server/src/admin/params.js";
import { createHazards, type ActiveQuake, type BoardPort, type HazardPlan } from "../../M1-game-server/src/hazards/index.js";
import type { AdminStep, PostTickHook } from "../../M1-game-server/src/loop/tick.js";
import type { Match } from "../../M1-game-server/src/match/match.js";
import { matchControl } from "../../M1-game-server/src/match/match-step.js";
import type { ParamSink } from "../../M1-game-server/src/admin/admin.js";
import type { DeliveryCityPlan } from "../../M1-game-server/src/delivery/types.js";
import { MetricsCollector } from "../../M1-game-server/src/state/metrics.js";
import { MAX_PLAYERS, type WorldState } from "../../M1-game-server/src/state/world.js";
import type { BroadcastHub } from "../../M2-network/src/broadcast/broadcastHub.js";
import type { InputQueue } from "../../M2-network/src/queue/inputQueue.js";
import { DEFAULT_PATHS, type M2Server } from "../../M2-network/src/server.js";

// One file for both parts of M1 that read the city plan: hazards (M1-4) and deliveries (M1-3).
const plan: HazardPlan & DeliveryCityPlan = JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8"));

/** The LED board for M1-4 and M1-5 (I10); without it the admin earthquake starts at once. */
export interface AdminBoard {
  port: BoardPort;
  sink: ParamSink;
}

const NO_BOARD: AdminBoard = { port: { connected: false, vibrate: () => false }, sink: () => {} };

export function createAdmin(
  server: M2Server,
  hub: BroadcastHub,
  queue: InputQueue,
  match: Match,
  world: WorldState,
  board: AdminBoard | null = null,
) {
  const params = new ParamRegistry(PARAMS);
  const hazards = createHazards({
    params, plan,
    // The board shakes first and its event starts the quake; no event in time, M1 starts it (K11).
    board: (board ?? NO_BOARD).port,
  });
  const handler = new AdminHandler({
    params,
    match: matchControl(match, world),
    hazards: hazards.control,
    network: server,
    sinks: board ? { M4: hub.netParam, M6: board.sink } : { M4: hub.netParam },
  });
  hub.params(params.list().map(row => ({ ...row })));

  let metrics = new MetricsCollector(MAX_PLAYERS);
  const step: AdminStep = {
    apply(commands) {
      for (const command of commands) {
        const { reply, notice, params } = handler.apply(command);
        const sender = queue.adminSender(command);
        if (sender !== undefined) server.send(sender, reply);
        if (!reply.ok) continue;
        if (command.name === "reset") {
          // A start can follow reset in the same tick, skipping the lobby hook.
          hazards.clear(world);
          metrics = new MetricsCollector(MAX_PLAYERS);
        }
        hub.commandAccepted(command.name, command.args);
        if (notice) hub.paramChanged(notice.name, notice.value);
        if (params) hub.params(params.list.map(row => ({ ...row })));
      }
    },
  };

  let previous: ActiveQuake | null = null;
  const feed: PostTickHook = {
    afterTick(w, input) {
      const quake = hazards.quakes.active;
      if (quake !== previous) {
        hub.board({ quake: quake ? { mag: quake.magnitude, zone: quake.zone, source: quake.source } : null });
        previous = quake;
      }

      if (w.phase === "playing") {
        for (const fall of w.lastFalls) metrics.recordFall(fall.player);
      }
      metrics.afterTick(w, input);
      const sample = metrics.latest();
      if (sample?.tick !== w.tick) return;
      const time = Date.now();
      hub.metrics([
        ...sample.scores.map((value, i) => ({ name: `score.${i}`, value, time })),
        ...sample.speeds.map((value, i) => ({ name: `speed.${i}_mps`, value, time })),
        ...sample.falls.map((value, i) => ({ name: `falls.${i}`, value, time })),
        { name: "traffic.car_count", value: sample.npcCount, time },
        { name: "traffic.npc_speed_mps", value: sample.meanNpcSpeed, time },
      ]);
    },
  };
  return { handler, hazards, step, feed, params, plan };
}
