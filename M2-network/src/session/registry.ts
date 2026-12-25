import type { GameCode } from "../http/gameCode.js";
import { MAX_PLAYERS, type PlayerEvents, type Session } from "./types.js";

export type HelloResult =
  | { ok: true; playerNo: number; returning: boolean; replacedConnId?: number; team?: number }
  | { ok: false; reason: "bad_code" | "too_many_codes" | "full" | "bad_hello" };

/** A player place. It stays with the player key while the link is down. */
interface Slot {
  playerKey: string;
  playerNo: number;
  name: string;
  connId: number | null;
  /** The team M1 accepted (`answerJoin`), if any. */
  team?: number;
  /** Joins that M1 has not answered yet. */
  asked: number;
}

/**
 * Sessions and access (M2-1). Pure logic without sockets, so it is tested alone.
 *
 * - One session for each phone link and one admin session.
 * - A new admin link takes the place of the old one.
 * - The player key keeps the same player number after a reload or a lost link.
 * - At most 8 players. A new key gets "full" when all places are taken.
 * - A place without a team is free again when its link closes. With a team M1 decides (`release`).
 */
export class SessionRegistry {
  private sessions = new Map<number, Session>();
  private slots = new Map<string, Slot>();
  private adminConnId: number | null = null;

  constructor(
    private readonly gameCode: GameCode,
    private readonly events: PlayerEvents,
    private readonly now: () => number = Date.now,
  ) {}

  /** A new link opened. Players are not admitted until their hello. */
  open(connId: number, role: "player" | "admin"): { replacedAdmin?: number } {
    this.sessions.set(connId, {
      connId,
      role,
      lastSeq: -1,
      msgsIn: 0,
      bytesIn: 0,
      openedAt: this.now(),
    });
    if (role !== "admin") return {};
    const old = this.adminConnId;
    this.adminConnId = connId;
    if (old === null) return {};
    this.sessions.delete(old);
    return { replacedAdmin: old };
  }

  /** Hello from a phone: player key, name and game code. `from` is its address, to limit wrong codes. */
  hello(connId: number, msg: { playerKey?: unknown; name?: unknown; code?: unknown }, from = ""): HelloResult {
    const session = this.sessions.get(connId);
    const key = msg.playerKey;
    if (!session || session.role !== "player" || session.playerKey !== undefined) {
      return { ok: false, reason: "bad_hello" };
    }
    if (typeof key !== "string" || key.length === 0 || key.length > 64) {
      return { ok: false, reason: "bad_hello" };
    }
    const name = typeof msg.name === "string" ? msg.name.slice(0, 24) : "";

    const known = this.slots.get(key);
    // A known key was already let in, so it may come back without the new code.
    if (!known) {
      const code = this.gameCode.check(msg.code, from);
      if (code !== "ok") return { ok: false, reason: code === "wait" ? "too_many_codes" : "bad_code" };
    }

    if (known) {
      const replacedConnId = known.connId ?? undefined;
      const returning = known.connId === null;
      if (replacedConnId !== undefined) this.sessions.delete(replacedConnId);
      known.connId = connId;
      if (name) known.name = name;
      this.bind(session, known);
      if (returning) this.events.returned({ playerKey: key, playerNo: known.playerNo });
      return { ok: true, playerNo: known.playerNo, returning, replacedConnId, team: known.team };
    }

    const playerNo = this.freeNumber();
    if (playerNo === null) return { ok: false, reason: "full" };
    const slot: Slot = { playerKey: key, playerNo, name, connId, asked: 0 };
    this.slots.set(key, slot);
    this.bind(session, slot);
    return { ok: true, playerNo, returning: false };
  }

  /** Join with a team. Checking the team is M1's work, M2 only passes it on. */
  join(connId: number, team: unknown): boolean {
    const s = this.sessions.get(connId);
    if (!s?.playerKey || s.playerNo === undefined) return false;
    if (typeof team !== "number" || !Number.isInteger(team)) return false;
    const slot = this.slots.get(s.playerKey);
    if (slot) slot.asked++;
    this.events.join({ playerKey: s.playerKey, playerNo: s.playerNo, name: s.name ?? "", team });
    return true;
  }

  /**
   * M1's answer to a join. An accepted team is kept with the player place.
   * Gives the open link of that player, or undefined when the key is unknown or its link is
   * down (a player that comes back later still gets its accepted team after the welcome).
   */
  answerJoin(a: { playerKey: string; ok: boolean; team?: number }): { connId: number; playerNo: number } | undefined {
    const slot = this.slots.get(a.playerKey);
    if (!slot) return undefined;
    if (slot.asked > 0) slot.asked--;
    if (a.ok) {
      slot.team = a.team;
      const session = slot.connId === null ? undefined : this.sessions.get(slot.connId);
      if (session) session.team = a.team;
    }
    this.freeUnused(slot);
    return slot.connId === null ? undefined : { connId: slot.connId, playerNo: slot.playerNo };
  }

  /** A link closed. `left`: the player pressed "leave", so M1 frees the place at once in the lobby. */
  close(connId: number, left = false): void {
    const s = this.sessions.get(connId);
    if (!s) return;
    this.sessions.delete(connId);
    if (s.role === "admin") {
      if (this.adminConnId === connId) this.adminConnId = null;
      return;
    }
    const slot = s.playerKey ? this.slots.get(s.playerKey) : undefined;
    if (slot && slot.connId === connId) {
      slot.connId = null;
      // M1 does not know a phone that never asked for a team.
      if (this.freeUnused(slot)) return;
      this.events.lost({ playerKey: slot.playerKey, playerNo: slot.playerNo, ...(left ? { left: true as const } : {}) });
    }
  }

  /** Frees a player place for good. M1 decides when: away too long in the lobby, or at the reset. */
  release(playerKey: string): void {
    this.slots.delete(playerKey);
  }

  get(connId: number): Session | undefined {
    return this.sessions.get(connId);
  }

  get adminConn(): number | null {
    return this.adminConnId;
  }

  /** Open links of admitted players (M2-3 sends the state to these). */
  playerConns(): Array<{ connId: number; playerNo: number }> {
    const out: Array<{ connId: number; playerNo: number }> = [];
    for (const slot of this.slots.values()) {
      if (slot.connId !== null) out.push({ connId: slot.connId, playerNo: slot.playerNo });
    }
    return out;
  }

  players(): Array<{ playerKey: string; playerNo: number; name: string; connected: boolean }> {
    return [...this.slots.values()]
      .map((s) => ({ playerKey: s.playerKey, playerNo: s.playerNo, name: s.name, connected: s.connId !== null }))
      .sort((a, b) => a.playerNo - b.playerNo);
  }

  /** A place with no link, no team and no open question to M1 is free again. */
  private freeUnused(slot: Slot): boolean {
    if (slot.connId !== null || slot.team !== undefined || slot.asked > 0) return false;
    return this.slots.delete(slot.playerKey);
  }

  private bind(session: Session, slot: Slot): void {
    session.playerKey = slot.playerKey;
    session.playerNo = slot.playerNo;
    session.team = slot.team;
    session.name = slot.name;
  }

  private freeNumber(): number | null {
    const used = new Set([...this.slots.values()].map((s) => s.playerNo));
    for (let n = 0; n < MAX_PLAYERS; n++) if (!used.has(n)) return n;
    return null;
  }
}
