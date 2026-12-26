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
import { MetricsCollector, type NetMetric } from "../../M1-game-server/src/state/metrics.js";
import { MAX_PLAYERS, type WorldState } from "../../M1-game-server/src/state/world.js";
import type { BroadcastHub } from "../../M2-network/src/broadcast/broadcastHub.js";
import type { InputQueue } from "../../M2-network/src/queue/inputQueue.js";
import { DEFAULT_PATHS, type M2Server } from "../../M2-network/src/server.js";

// One file for both parts of M1 that read the city plan: hazards (M1-4) and deliveries (M1-3).
const plan: HazardPlan & DeliveryCityPlan = JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8"));

/** How an accepted admin command reads in the event log. */
function describeCommand(name: string, args: Record<string, unknown> | undefined): string {
  const a = args ?? {};
  switch (name) {
    case "start": return "Admin oyunu başlattı";
    case "pause": return "Admin oyunu duraklattı";
    case "resume": return "Admin oyunu sürdürdü";
    case "end": return "Admin oyunu bitirdi";
    case "reset": return "Admin lobiye döndü";
    case "new_code": return "Admin yeni oyun kodu aldı";
    case "param_set": return `Parametre: ${String(a.name)} = ${String(a.value)}`;
    case "param_reset": return "Parametreler başlangıç değerlerine döndü";
    case "obstacle_add": return `Admin engel ekledi: ${String(a.type)}`;
    case "obstacle_remove": return `Admin engeli kaldırdı (#${String(a.id)})`;
    case "road_close": return `Admin yolu kapattı (yol ${String(a.segment)})`;
    case "obstacle_ahead": return `Admin oyuncu ${Number(a.player) + 1} önüne engel koydu: ${String(a.type)}`;
    case "quake": return `Admin depremi: güç ${String(a.mag)}, bölge ${a.zone === -1 ? "tüm tahta" : String(a.zone)}`;
    default: return `Admin komutu: ${name}`;
  }
}

/** How often the panel hears of an earthquake that goes on (`quake.duration_s` is up to 60 s, a pause adds to it). */
const QUAKE_AGAIN_MS = 5000;

export function createAdmin(
  server: M2Server,
  hub: BroadcastHub,
  queue: InputQueue,
  match: Match,
  world: WorldState,
  /** A line for the event log (I2). */
  log: (message: string) => void = () => {},
  /** The LED board for M1-4 (I10); without it the admin earthquake starts at once. */
  boardPort: BoardPort = { connected: false, vibrate: () => false },
  /** The LED board for M1-5: the parameters of M6; null: no board link, they are refused. */
  board: { sink: ParamSink } | null = null,
) {
  const params = new ParamRegistry(PARAMS);
  // The match has its own number of places; from the start it is the one the admin page shows.
  match.setPerTeam(params.get("game.team_size"));
  const hazards = createHazards({
    params, plan,
    // The board shakes first and its event starts the quake; no event in time, M1 starts it (K11).
    board: boardPort,
    // In a game for 4, four numbers are empty: they do not fall and do not keep obstacles away.
    inGame: (no) => match.roster.some((p) => p.playerNo === no),
  });
  const handler = new AdminHandler({
    params,
    match: matchControl(match, world),
    hazards: hazards.control,
    network: server,
    // M3Adapter reads the registry every tick (readParams), so the sink only has to exist.
    // M2: delay, jitter and loss of the phone links and the board link (M2-4 emulator, `server.netem`).
    // M6: brightness and current limit of the LED board, only with a board link.
    sinks: {
      M2: (name, value) => {
        if (!server.setParam(name, value)) board?.sink(name, value); // `board.state_hz`
      },
      M3: () => {},
      M4: hub.netParam,
      ...(board ? { M6: board.sink } : {}),
    },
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
          const network = metrics.network;
          metrics = new MetricsCollector(MAX_PLAYERS);
          metrics.setNetwork(network);
        }
        hub.commandAccepted(command.name, command.args);
        log(describeCommand(command.name, command.args));
        if (notice) hub.paramChanged(notice.name, notice.value);
        if (params) hub.params(params.list.map(row => ({ ...row })));
      }
    },
  };

  let previous: ActiveQuake | null = null;
  let quakeSentAt = 0;
  const feed: PostTickHook = {
    afterTick(w, input) {
      const quake = hazards.quakes.active;
      // Sent again while it goes on: M2-3 forgets an earthquake that it does not hear of for 20 s.
      if (quake !== previous || (quake && Date.now() - quakeSentAt >= QUAKE_AGAIN_MS)) {
        quakeSentAt = Date.now();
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
        // Network metrics of the phones: M2 measured them, M1 adds them to the admin graphs (v2.1 M1 5.3).
        ...sample.network.flatMap((m) => [
          { name: `net.${m.player}.ping_ms`, value: m.pingMs, time },
          { name: `net.${m.player}.jitter_ms`, value: m.jitterMs, time },
          { name: `net.${m.player}.fps`, value: m.fps, time },
        ]),
      ]);
    },
  };
  const network = (list: readonly NetMetric[]) => metrics.setNetwork(list);
  return { handler, hazards, step, feed, network, params, plan };
}
