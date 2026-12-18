/**
 * The admin state (M2-3): M1's game state in the shape that the admin page reads.
 *
 * contracts/messages.md, `state` (server → admin): "shape: `AdminState` in M5-1". The admin
 * page checks every field and drops the whole message when one does not fit (#114), so the
 * game state of M1-1 (`buildGameState`, #78) is turned into exactly that shape here:
 *
 *   phase            ← phase
 *   timeLeftSeconds  ← remainingSeconds
 *   gameCode         ← the current game code of M2-1
 *   players[]        ← {id: index, team, name, bot: isBot, connected, x: pose.x, z: pose.z, fallen: pose.fallen}
 *   npcCars[]        ← {id, x, z}
 *   obstacles[]      ← {id, type, segment, lane, pos, length?}
 *   deliveryPoints[] ← the current target of every player that has one:
 *                      {id: player index, x, z} from `delivery.compassTarget`
 *                      (the same points the board gets from M1-1 `buildBoardState`)
 *   queues[]         ← queues: the package queue of each team (M1-3)
 *                      {team, waiting, size, nextInSeconds, delivered, missed, total}
 *
 * A field that is missing or not a number becomes 0 (a string becomes ""), so one bad value
 * does not cost the admin the whole state.
 */

export type AdminPhase = "lobby" | "countdown" | "playing" | "paused" | "ended";

export interface AdminState {
  phase: AdminPhase;
  timeLeftSeconds: number;
  gameCode: string;
  /** `bot`: the slot is played by a bot (or is still empty, before the game starts). `connected`: the phone is there. */
  players: { id: number; team: number; name: string; bot: boolean; connected: boolean; x: number; z: number; fallen: boolean }[];
  npcCars: { id: number; x: number; z: number }[];
  obstacles: { id: number; type: string; segment: number; lane: number; pos: number; length?: number }[];
  deliveryPoints: { id: number; x: number; z: number }[];
  /** Package queue of each team; empty outside a game. */
  queues: { team: number; waiting: number; size: number; nextInSeconds: number; delivered: number; missed: number; total: number }[];
}

const PHASES: readonly string[] = ["lobby", "countdown", "playing", "paused", "ended"];

type Rec = Record<string, unknown>;

function rec(v: unknown): Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Rec) : {};
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function list(v: unknown): Rec[] {
  return Array.isArray(v) ? v.map(rec) : [];
}

/** The state before the first tick, so that a snapshot always has a state. */
export function emptyAdminState(gameCode = ""): AdminState {
  return {
    phase: "lobby",
    timeLeftSeconds: 0,
    gameCode,
    players: [],
    npcCars: [],
    obstacles: [],
    deliveryPoints: [],
    queues: [],
  };
}

export function toAdminState(game: unknown, gameCode = ""): AdminState {
  const g = rec(game);
  const phase = typeof g.phase === "string" && PHASES.includes(g.phase) ? (g.phase as AdminPhase) : "lobby";
  const players = list(g.players);
  return {
    phase,
    timeLeftSeconds: Math.max(0, num(g.remainingSeconds)),
    gameCode,
    players: players.map((p) => {
      const pose = rec(p.pose);
      return { id: num(p.index), team: num(p.team), name: typeof p.name === "string" ? p.name : "", bot: p.isBot === true, connected: p.connected === true, x: num(pose.x), z: num(pose.z), fallen: pose.fallen === true };
    }),
    npcCars: list(g.npcCars).map((c) => ({ id: num(c.id), x: num(c.x), z: num(c.z) })),
    obstacles: list(g.obstacles).map((o) => ({
      id: num(o.id),
      type: typeof o.type === "string" ? o.type : "",
      segment: num(o.segment),
      lane: num(o.lane),
      pos: num(o.pos),
      ...(typeof o.length === "number" && o.length > 0 ? { length: o.length } : {}),
    })),
    deliveryPoints: players.flatMap((p) => {
      const d = rec(p.delivery);
      if (typeof d.targetPoint !== "number" || !(d.targetPoint >= 0)) return [];
      const at = rec(d.compassTarget);
      return [{ id: num(p.index), x: num(at.x), z: num(at.z) }];
    }),
    queues: list(g.queues).map((q) => ({
      team: num(q.team),
      waiting: num(q.waiting),
      size: num(q.size),
      nextInSeconds: num(q.nextInSeconds),
      delivered: num(q.delivered),
      missed: num(q.missed),
      total: num(q.total),
    })),
  };
}
