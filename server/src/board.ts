// The LED board in the game server (I10, #165).
//
//   board ──Q (hit / motors)──► M2-4 BoardLink ──► M2-2 input queue ──► M1-4 earthquake
//   board ◄──V (vibrate)──────────────────────────── M1-4 admin earthquake (BoardPort)
//   board ◄──S (board state, 10–30/s)─────────────── M1 buildBoardState after each tick
//   board ◄──C (config)────────────────────────────── admin parameters of M6
//   admin ◄── M2-3 board data (link, delay, loss, seismic graph, earthquake)
//
// The board finds the server itself (contracts/board_protocol.md section 7): a Hello
// broadcast on the board port, or its backup address. Without a board the game runs
// as before; M1 starts the admin earthquake directly (K11).

import type { ParamSink } from "../../M1-game-server/src/admin/admin.js";
import type { BoardPort } from "../../M1-game-server/src/hazards/index.js";
import type { PostTickHook } from "../../M1-game-server/src/loop/tick.js";
import { TICK_RATE, type WorldState } from "../../M1-game-server/src/state/world.js";
import type { Match } from "../../M1-game-server/src/match/match.js";
import { buildBoardState } from "../../M1-game-server/src/state/state-builder.js";
import { toBoardEvent } from "../../M2-network/src/board/boardEvent.js";
import { BoardFeed, type BoardSink } from "../../M2-network/src/board/boardFeed.js";
import type { VibrateCommand } from "../../M2-network/src/board/checks.js";
import { BoardLink } from "../../M2-network/src/board/boardLink.js";
import type { NetemSettings } from "../../M2-network/src/netem/netem.js";
import type { InputQueue } from "../../M2-network/src/queue/inputQueue.js";

/** Port of the board link (TCP and UDP), the same as the board program's. */
export const BOARD_PORT = 47100;

/**
 * Light and dark colour of each team, place = 2 × team + tone (board_protocol.md, `C`).
 * The hues of the logos as an LED can show them, but Alelade is blue here: an LED has no dark
 * teal, and the bright one did not look like the team. The hues are the same as
 * kDefaultTones of the board: two hues per team, so that a small dot can be named.
 */
export const BOARD_TONES: readonly (readonly [number, number, number])[] = [
  [80, 160, 255], [0, 60, 220],
  [120, 255, 0], [0, 255, 60],
  [255, 0, 170], [200, 0, 255],
  [255, 210, 0], [255, 90, 0],
];

/** No time and no strength: the board stops its motors (board_protocol.md, `V`). */
const STOP: VibrateCommand = { mask: 15, duty: 0, ms: 0, ramp_ms: 0 };

export interface BoardOptions {
  /** 0 picks a free port (tests). */
  port: number;
  host?: string;
  /** Version of the city plan (city_plan.json `version`); the board compares it with its own. */
  plan: string;
  /** The store of each team (index = team), metres: the players wait there before the game. */
  stores: readonly { x: number; z: number }[];
  /** The roads of the city plan: an obstacle on a junction lights all of its roads. */
  segments?: readonly { id: number; a: number; b: number }[];
  /** Start values of `board.brightness` and `board.max_ma`. */
  brightness: number;
  maxMa: number;
  /**
   * Network queue settings shared with M2 (`server.netem`), so the admin's
   * `board.<up|down>.<delay_ms|jitter_ms|loss_pct>` reach the board link.
   * Default: the link's own settings, which the admin does not change.
   */
  netem?: NetemSettings;
}

export interface Board {
  readonly link: BoardLink;
  /** The port the link listens on (TCP and UDP). */
  readonly listenPort: number;
  /** For `createHazards`: the admin earthquake asks the board to shake. */
  readonly port: BoardPort;
  /** After each tick: the board state from M1's world. */
  readonly hook: PostTickHook;
  /** M1-5 sink for `board.brightness`, `board.max_ma` and `board.hit_sensor` (owner M6) and `board.state_hz` (owner M2). */
  readonly sink: ParamSink;
  close(): Promise<void>;
}

export async function startBoard(sink: BoardSink, queue: InputQueue, match: Match, opts: BoardOptions): Promise<Board> {
  const feed = new BoardFeed(sink);
  // `board.hit_sensor`: on at the start. Turn it off in the panel if a bad cable sends hits that nobody made.
  let hitsOn = true;
  // A hit or the motors: one earthquake event for M1, in the next tick.
  const events = feed.events({ quake: (e) => queue.boardEvent(toBoardEvent(e)) });
  const link = new BoardLink({
    port: opts.port,
    host: opts.host,
    netem: opts.netem,
    events: {
      ...events,
      quake: (e) => {
        if (e.src !== "hit" || hitsOn) events.quake?.(e); // the answer of the motors always counts
      },
    },
  });
  const listenPort = await link.start();
  feed.start(link);

  const config = { plan: opts.plan, bright: opts.brightness, max_ma: opts.maxMa, tones: BOARD_TONES.map((t) => [...t]) };
  link.setConfig(config);

  const port: BoardPort = {
    get connected() {
      return link.metrics().connected;
    },
    vibrate(cmd) {
      if (!link.vibrate(cmd)) return false;
      shaking = cmd.duty > 0 && cmd.ms > 0 ? { cmd, leftMs: cmd.ms, on: true } : null;
      return true;
    },
  };

  // The board runs a vibrate command to its end by itself. The earthquake of the game stands still
  // in a pause and is over when the game is over, so the motors do the same.
  let shaking: { cmd: VibrateCommand; leftMs: number; on: boolean } | null = null;
  const followGame = (phase: WorldState["phase"]) => {
    if (!shaking) return;
    if (phase === "playing") {
      if (!shaking.on) shaking.on = link.vibrate({ ...shaking.cmd, ms: Math.round(shaking.leftMs) });
      shaking.leftMs -= 1000 / TICK_RATE;
      if (shaking.leftMs <= 0) shaking = null;
      return;
    }
    if (shaking.on) link.vibrate(STOP);
    shaking.on = false;
    if (phase !== "paused") shaking = null;
  };

  const hook: PostTickHook = {
    afterTick(w) {
      followGame(w.phase);
      const state = buildBoardState(w, opts.stores, opts.segments);
      link.setWorldState({ ...state, winners: w.phase === "ended" ? match.winners : undefined });
    },
  };

  // M1-5 pushes every value at each start; the board gets a new config only on a change.
  const paramSink: ParamSink = (name, value) => {
    if (name === "board.brightness" && value !== config.bright) config.bright = value;
    else if (name === "board.hit_sensor") return void (hitsOn = value >= 0.5);
    else if (name === "board.state_hz") return void link.setParam(name, value);
    else if (name === "board.max_ma" && value !== config.max_ma) config.max_ma = value;
    else return;
    link.setConfig(config);
  };

  return {
    link,
    listenPort,
    port,
    hook,
    sink: paramSink,
    async close() {
      feed.stop();
      await link.close();
    },
  };
}
