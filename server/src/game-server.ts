// The game server: M1 and M2 in one process (I1, #156).
//
//   phone ──► M2-1 session ──► M2-2 checks ──► M2-2 input queue ──► M1 tick
//   phone ◄── M2-1 joined / bad_join  ◄────────── M1-2 join answers ◄──┘
//                                     ◄── M2-3 broadcast ◄── M1 game state
//
// The modules are separate packages, so they are imported by path. Each module keeps its
// own fakes for its own tests and demos; here only the parts that are not written yet are
// stand-ins. M3 runs for real through `M3Adapter` (I3); the LED board (I10) is optional (`boardPort`).

import { readFileSync } from "node:fs";
import { createAdmin } from "./admin.js";
import { startBoard, type Board } from "./board.js";
import { M3Adapter, type M3Plan } from "./m3-adapter.js";
import { GameLog } from "./game-log.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import type { BoardPort } from "../../M1-game-server/src/hazards/index.js";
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
import { PHYSICS_PARAM_KEYS } from "../../M3-physics-traffic/src/physics/params.js";
import type { PhysicsParams } from "../../M3-physics-traffic/src/physics/types.js";
import { createInitialWorld, defaultPose, MAX_PLAYERS, type WorldState } from "../../M1-game-server/src/state/world.js";
import { attachBroadcast, type BroadcastHub } from "../../M2-network/src/broadcast/broadcastHub.js";
import { createInbound } from "../../M2-network/src/codec/inbound.js";
import { InputQueue } from "../../M2-network/src/queue/inputQueue.js";
import { DEFAULT_PATHS, startM2Server, type M2Options, type M2Server } from "../../M2-network/src/server.js";
import { checkVibrate } from "../../M2-network/src/board/checks.js";
import { NetemQueue, NetemSettings } from "../../M2-network/src/netem/netem.js";
import type { Session } from "../../M2-network/src/session/types.js";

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
  /** Another M3 for tests (`standStillM3`, a scripted one). Default: the real M3 (`M3Adapter`). */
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
  /** Folder of the game recordings. Default `M1-game-server/logs`; `false` writes none. */
  logDir?: string | false;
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

/** M3 stand-in for tests: motorcycles stand still, no NPC cars, no bots. */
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

/** Messages that the network emulator may lose: the ones that come again anyway (v2.1 6.5: joins and replies are never lost). */
const LOSABLE = new Set(["state", "ping", "pong", "control"]);

function losable(msg: unknown): boolean {
  const t = (msg as { t?: unknown } | null)?.t;
  return typeof t === "string" && LOSABLE.has(t);
}

/**
 * The network emulator of M2-4 (`NetemSettings`, `NetemQueue`) on the phone links: what the
 * server sends to a phone goes through its "down" queue, what the phone sends through its "up"
 * queue. The admin sets delay, jitter and loss with `net.<p>.<up|down>.<…>` (owner M2).
 */
function phoneLinks(netem: NetemSettings) {
  const links = new Map<number, { up: NetemQueue<() => void>; down: NetemQueue<() => void> }>();
  const link = (player: number) => {
    let l = links.get(player);
    if (!l) {
      l = {
        up: new NetemQueue<() => void>((run) => run(), { ordered: true }),
        down: new NetemQueue<() => void>((run) => run(), { ordered: true }),
      };
      netem.bind(player, l);
      links.set(player, l);
    }
    return l;
  };
  const playerOf = (server: M2Server, connId: number): number | undefined => {
    const s = server.registry.get(connId);
    return s?.role === "player" ? s.playerNo : undefined;
  };
  return {
    /** The M2 server as the broadcaster sees it: sending to a phone goes through the down queue. */
    wrap(server: M2Server): M2Server {
      return {
        ...server,
        send(connId, msg) {
          const p = playerOf(server, connId);
          if (p === undefined) return server.send(connId, msg);
          link(p).down.push(() => server.send(connId, msg), losable(msg));
        },
        sendRaw(connId, bytes) {
          const p = playerOf(server, connId);
          if (p === undefined) return server.sendRaw(connId, bytes);
          link(p).down.push(() => server.sendRaw(connId, bytes), true); // encoded game states
        },
      };
    },
    /** A message from a phone goes through its up queue before M2-2 reads it. */
    inbound(on: (session: Session, msg: unknown, bytes: number) => void) {
      return (session: Session, msg: unknown, bytes: number) => {
        if (session.role !== "player" || session.playerNo === undefined) return on(session, msg, bytes);
        link(session.playerNo).up.push(() => on(session, msg, bytes), losable(msg));
      };
    },
  };
}

export async function startGameServer(opts: GameServerOptions = {}): Promise<GameServer> {
  const queue = new InputQueue();
  let m2: M2Server | undefined;
  let hub: BroadcastHub | undefined;
  const netem = new NetemSettings();
  const links = phoneLinks(netem);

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
    onMessage: links.inbound(inbound.onMessage),
    admit: inbound.admit,
  });
  const server = m2;
  let admin: ReturnType<typeof createAdmin> | undefined;
  hub = attachBroadcast({
    server: links.wrap(server),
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
  // The board as M1-4 sees it. Whether it is connected comes from the tick input, not from the
  // live link, so a recording plays back to the same game without a board (`replayGame`).
  let board: Board | null = null;
  let boardConnected = false;
  const quakeBoard: BoardPort = {
    get connected() {
      return boardConnected;
    },
    vibrate: (cmd) => (board ? board.port.vibrate(cmd) : checkVibrate(cmd) === null),
  };
  const hasBoard = opts.boardPort != null;
  // Before `startBoard`, which waits: from here on phones and panels may already ask for the parameters.
  const adminParts = createAdmin(
    server, h, queue, match, world, (message) => log.add(message), netem, quakeBoard,
    hasBoard ? { sink: (name, value) => board?.sink(name, value) } : null,
  );
  admin = adminParts;
  if (opts.boardPort != null) {
    board = await startBoard(h, queue, match, {
      port: opts.boardPort,
      host: opts.boardHost,
      plan: cityPlanVersion(opts.paths?.cityPlanFile ?? DEFAULT_PATHS.cityPlanFile),
      stores: [...adminParts.plan.stores].sort((a, b) => a.team - b.team).map((s) => s.pickup),
      brightness: paramStart("board.brightness"),
      maxMa: paramStart("board.max_ma"),
      netem,
    });
  }
  const matchStep = new RealMatchStep(match);
  const m3 = opts.m3 ?? new M3Adapter({
    plan: JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8")) as M3Plan,
    roster: () => match.roster,
    world: () => world,
    params: admin.params,
    seed,
  });
  const answerJoins: PostTickHook = {
    afterTick(w) {
      for (const a of w.joinAnswers) server.answerJoin(a);
    },
  };
  // The phones predict their own motorcycle with the same M3 rules, so they need the same
  // physics values as the server: the admin's top speed, grip, ... and each player's speed factor.
  // Without them a phone keeps the start values and, above them, slows its motorcycle down
  // until the next server state pulls it up again.
  const registry = admin.params;
  const physics = () => {
    const values = {} as Record<keyof PhysicsParams, number>;
    for (const [field, name] of Object.entries(PHYSICS_PARAM_KEYS) as [keyof PhysicsParams, string][]) {
      values[field] = registry.get(name);
    }
    const speedFactors = Array.from({ length: MAX_PLAYERS }, (_, p) => registry.get(`players.${p}.speed_factor`));
    return { ...values, speedFactors };
  };
  const publish: PostTickHook = {
    afterTick(w) {
      h.publish({ tick: w.tick, game: { ...buildGameState(w), physics: physics() } });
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
    admin: adminParts.step,
    match: matchStep,
    delivery,
    hazards: admin.hazards.step,
    m3,
    hooks: [delivery, deliveryMetrics, answerJoins, admin.feed, log.hook(() => matchStep.lastEvents), publish, lagNote, ...(board ? [board.hook] : [])],
    // One control per player per tick, oldest first: the phone predicts with the same steps (M4-4).
    controlQueue: new ControlQueue(MAX_PLAYERS),
  };
  // M2's tick input has a few extra fields (player numbers of lost players); M1 ignores them.
  const useInput = (input: TickInput): TickInput => {
    boardConnected = input.boardConnected === true;
    return input;
  };
  const takeInput = (): TickInput => {
    const input: TickInput = queue.take();
    if (board?.port.connected) input.boardConnected = true;
    return useInput(input);
  };
  loop = new GameLoop(world, new SeededRng(seed), deps, takeInput);
  const running = loop;
  if (opts.run !== false) running.start();

  return {
    m2: server,
    world,
    match,
    queue,
    hub: h,
    admin: adminParts,
    board,
    log,
    loopStats: () => running.stats,
    tick: () => running.runSync(1),
    runInput: (input) => running.runSync(1, () => useInput(input)),
    async close() {
      running.stop();
      await board?.close();
      h.close();
      await server.close();
      await log.close();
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
