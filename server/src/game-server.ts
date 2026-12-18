// The game server: M1 and M2 in one process (I1, #156).
//
//   phone ──► M2-1 session ──► M2-2 checks ──► M2-2 input queue ──► M1 tick
//   phone ◄── M2-1 joined / bad_join  ◄────────── M1-2 join answers ◄──┘
//                                     ◄── M2-3 broadcast ◄── M1 game state
//
// The modules are separate packages, so they are imported by path. Each module keeps its
// own fakes for its own tests and demos; here only the parts that are not written yet are
// stand-ins: M3 (I3, I4). The board (I10) is optional (`boardPort`).

import { readFileSync } from "node:fs";
import { createAdmin } from "./admin.js";
import { startBoard, type Board } from "./board.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { GameLoop } from "../../M1-game-server/src/loop/game-loop.js";
import { SeededRng } from "../../M1-game-server/src/loop/rng.js";
import {
  type M3Proxy,
  type PostTickHook,
  type TickDeps,
} from "../../M1-game-server/src/loop/tick.js";
import type { TickInput } from "../../M1-game-server/src/loop/types.js";
import { Match, type MatchConfig } from "../../M1-game-server/src/match/match.js";
import { RealMatchStep } from "../../M1-game-server/src/match/match-step.js";
import { RealDeliveryStep } from "../../M1-game-server/src/delivery/delivery-step.js";
import { buildGameState } from "../../M1-game-server/src/state/state-builder.js";
import { createInitialWorld, defaultPose, MAX_PLAYERS, type WorldState } from "../../M1-game-server/src/state/world.js";
import { attachBroadcast, type BroadcastHub } from "../../M2-network/src/broadcast/broadcastHub.js";
import { createInbound } from "../../M2-network/src/codec/inbound.js";
import { InputQueue } from "../../M2-network/src/queue/inputQueue.js";
import { DEFAULT_PATHS, startM2Server, type M2Options, type M2Server } from "../../M2-network/src/server.js";

export interface GameServerOptions {
  /** HTTP and WebSocket port. Default 8080; 0 picks a free port (tests). */
  port?: number;
  /** Address in the QR code. Default: the LAN address. */
  publicHost?: string;
  /** Seed of the game's random numbers. Same seed and inputs, same game. */
  seed?: number;
  /** Static file places of M2 (tests point them to a temp folder). */
  paths?: M2Options["paths"];
  match?: Partial<MatchConfig>;
  /** Stand-in for M3 until the real adapter comes (I3, I4). */
  m3?: M3Proxy;
  /** Start the 30 Hz loop. Turn off in tests to call `tick()` by hand. Default true. */
  run?: boolean;
  /**
   * Port of the LED board link (I10): `BOARD_PORT` (47100) for the real board, 0 for a free
   * one (tests), null for no board link. Default null.
   */
  boardPort?: number | null;
  /** Address the board link listens on. Default all addresses. */
  boardHost?: string;
}

export interface GameServer {
  readonly m2: M2Server;
  readonly world: Readonly<WorldState>;
  readonly match: Match;
  readonly queue: InputQueue;
  readonly hub: BroadcastHub;
  /** M1-5 admin handler and M1-4 hazards of this server. */
  readonly admin: ReturnType<typeof createAdmin>;
  /** The LED board link, or null when it is off. */
  readonly board: Board | null;
  /** One tick by hand: takes the queue, runs M1, answers joins, sends the state. */
  tick(): void;
  close(): Promise<void>;
}

/** M3 stand-in: motorcycles stand still, no NPC cars, no bots. I3 and I4 replace it. */
export const standStillM3: M3Proxy = {
  traffic: () => ({
    npcCars: [],
    botControls: [],
    travelTimes: [],
    trafficMetrics: { npcCount: 0, meanNpcSpeed: 0, botRouteChanges: 0 },
  }),
  physics: () => ({
    poses: Array.from({ length: MAX_PLAYERS }, () => defaultPose()),
    collisions: [],
    falls: [],
  }),
};

export async function startGameServer(opts: GameServerOptions = {}): Promise<GameServer> {
  const queue = new InputQueue();
  let m2: M2Server | undefined;
  let hub: BroadcastHub | undefined;

  const inbound = createInbound({
    queue,
    send: (connId, msg) => m2?.send(connId, msg),
    onRequest(session, msg) {
      if (msg.t === "params_get") m2?.send(session.connId, admin.handler.paramsMessage());
    },
    others: (session, msg) => hub?.onMessage(session, msg),
  });

  m2 = await startM2Server({
    port: opts.port ?? 8080,
    publicHost: opts.publicHost,
    paths: opts.paths,
    events: queue,
    onMessage: inbound.onMessage,
    admit: inbound.admit,
  });
  const server = m2;
  hub = attachBroadcast({ server, gameCode: () => server.gameCode.value });
  const h = hub;

  const world = createInitialWorld();
  const match = new Match(opts.match);
  const board = opts.boardPort == null ? null : await startBoard(h, queue, match, {
    port: opts.boardPort,
    host: opts.boardHost,
    plan: cityPlanVersion(opts.paths?.cityPlanFile ?? DEFAULT_PATHS.cityPlanFile),
    brightness: paramStart("board.brightness"),
    maxMa: paramStart("board.max_ma"),
  });
  const admin = createAdmin(server, h, queue, match, world, board);
  const answerJoins: PostTickHook = {
    afterTick(w) {
      for (const a of w.joinAnswers) server.answerJoin(a);
    },
  };
  const publish: PostTickHook = {
    afterTick(w) {
      h.publish({ tick: w.tick, game: buildGameState(w) });
    },
  };
  // M1-3: packages, delivery points, compass, "Find me" and the team scores (I6).
  const delivery = new RealDeliveryStep({
    plan: admin.plan,
    params: admin.params,
    roster: () => match.roster,
  });
  // The admin's graphs of the deliveries (v2.1 M5: delivery time and distance).
  const deliveryMetrics: PostTickHook = {
    afterTick() {
      const done = delivery.takeDone();
      if (done.length === 0) return;
      const time = Date.now();
      h.metrics(done.flatMap((d) => [
        { name: "delivery.time_s", value: d.time_s, time },
        { name: "delivery.distance_m", value: d.distance_m, time },
      ]));
    },
  };
  const deps: TickDeps = {
    admin: admin.step,
    match: new RealMatchStep(match),
    delivery,
    hazards: admin.hazards.step,
    m3: opts.m3 ?? standStillM3,
    hooks: [delivery, deliveryMetrics, answerJoins, admin.feed, publish, ...(board ? [board.hook] : [])],
  };
  // M2's tick input has a few extra fields (player numbers of lost players); M1 ignores them.
  const takeInput = (): TickInput => queue.take();
  const loop = new GameLoop(world, new SeededRng(opts.seed ?? Date.now()), deps, takeInput);
  if (opts.run !== false) loop.start();

  return {
    m2: server,
    world,
    match,
    queue,
    hub: h,
    admin,
    board,
    tick: () => loop.runSync(1),
    async close() {
      loop.stop();
      await board?.close();
      h.close();
      await server.close();
    },
  };
}

function paramStart(name: string): number {
  const p = PARAMS.find((row) => row.name === name);
  if (!p) throw new Error(`no parameter ${name}`);
  return p.start;
}

/** `version` of the city plan; "" when the file has none (the board then does not compare). */
function cityPlanVersion(file: string): string {
  try {
    const v = (JSON.parse(readFileSync(file, "utf8")) as { version?: unknown }).version;
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}
