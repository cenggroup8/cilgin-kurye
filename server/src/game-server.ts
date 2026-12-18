// The game server: M1 and M2 in one process (I1, #156).
//
//   phone ──► M2-1 session ──► M2-2 checks ──► M2-2 input queue ──► M1 tick
//   phone ◄── M2-1 joined / bad_join  ◄────────── M1-2 join answers ◄──┘
//                                     ◄── M2-3 broadcast ◄── M1 game state
//
// The modules are separate packages, so they are imported by path. Each module keeps its
// own fakes for its own tests and demos; here only the parts that are not written yet are
// stand-ins: M3 (I3, I4) and the board (I10).

import { createAdmin } from "./admin.js";
import { GameLog } from "./game-log.js";
import { GameLoop, type LoopStats } from "../../M1-game-server/src/loop/game-loop.js";
import { SeededRng } from "../../M1-game-server/src/loop/rng.js";
import {
  ControlQueue,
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
import { startM2Server, type M2Options, type M2Server } from "../../M2-network/src/server.js";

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
  /** Folder of the game recordings. Default `M1-game-server/logs`; `false` writes none. */
  logDir?: string | false;
}

export interface GameServer {
  readonly m2: M2Server;
  readonly world: Readonly<WorldState>;
  readonly match: Match;
  readonly queue: InputQueue;
  readonly hub: BroadcastHub;
  /** The recording on disk and the event log of the admin (I2). */
  readonly log: GameLog;
  /** How the 30 Hz loop keeps up (ticks, late steps, longest backlog and tick). */
  loopStats(): Readonly<LoopStats>;
  /** One tick by hand with a given input instead of the queue (playing back a recording). */
  runInput(input: TickInput): void;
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
      if (msg.t === "params_get") m2?.send(session.connId, admin!.handler.paramsMessage());
      if (msg.t === "log_get") {
        const since = typeof msg.fields.since === "number" ? msg.fields.since : undefined;
        m2?.send(session.connId, { t: "log", entries: log.since(since) });
      }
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
  let admin: ReturnType<typeof createAdmin> | undefined;
  hub = attachBroadcast({
    server,
    gameCode: () => server.gameCode.value,
    // Twice per second, after each ping round: ping, jitter and frame rate of every phone go
    // to M1, which sends them to the panel with its other metrics (v2.1 M2 5.3, M1 5.3; I7, #162).
    toM1: (measures) =>
      admin?.network(measures.map((m) => ({ player: m.playerNo, pingMs: m.rttMs, jitterMs: m.jitterMs, fps: m.fps }))),
  });
  const h = hub;

  const seed = opts.seed ?? Date.now();
  const log = new GameLog({ seed, dir: opts.logDir, onEvent: (e) => h.event(e.message) });
  const world = createInitialWorld();
  const match = new Match(opts.match);
  admin = createAdmin(server, h, queue, match, world, (message) => log.add(message));
  const matchStep = new RealMatchStep(match);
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
  // A line in the event log when the loop was more than a few ticks late (I2): none is dropped.
  let loop: GameLoop | undefined;
  let lateSeen = 0;
  const lagNote: PostTickHook = {
    afterTick() {
      const backlog = loop?.stats.maxBacklog ?? 0;
      if (backlog <= Math.max(3, lateSeen)) return;
      lateSeen = backlog;
      log.add(`Sunucu ${backlog} tick geride kaldı; tick atlanmadı, sırayla işlendi`);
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
    match: matchStep,
    delivery,
    hazards: admin.hazards.step,
    m3: opts.m3 ?? standStillM3,
    hooks: [delivery, deliveryMetrics, answerJoins, admin.feed, log.hook(() => matchStep.lastEvents), publish, lagNote],
    // One control per player per tick, oldest first: the phone predicts with the same steps (M4-4).
    controlQueue: new ControlQueue(MAX_PLAYERS),
  };
  // M2's tick input has a few extra fields (player numbers of lost players); M1 ignores them.
  const takeInput = (): TickInput => queue.take();
  loop = new GameLoop(world, new SeededRng(seed), deps, takeInput);
  const running = loop;
  if (opts.run !== false) running.start();

  return {
    m2: server,
    world,
    match,
    queue,
    hub: h,
    log,
    loopStats: () => running.stats,
    tick: () => running.runSync(1),
    runInput: (input) => running.runSync(1, () => input),
    async close() {
      running.stop();
      h.close();
      await server.close();
      await log.close();
    },
  };
}
