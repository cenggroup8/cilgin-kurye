import type { Server } from "node:http";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { Codec } from "../codec/codec.js";
import { PHONE_IN, checkFields } from "../codec/schema.js";
import { samePin, sameSite } from "./adminAccess.js";
import { NetemQueue, type NetemSettings, type Scheduler } from "../netem/netem.js";
import type { SessionRegistry } from "./registry.js";
import { TEAM_COLORS, type JoinAnswer, type Session } from "./types.js";

/**
 * Accepts WebSocket links and keeps the session record (M2-1).
 *
 *   /ws        phones: the first message must be a hello
 *   /ws/admin  admin page: a new link takes the place of the old one. With `adminPin` the first
 *              message must be a login with the PIN; until then the old link stays
 *
 * Message shapes: contracts/messages.md (M2-2). Every message first goes through
 * `admit` (M2-2 limits, on the raw bytes), then it is decoded with the M2-2 codec.
 * Messages after the hello and the join go to onMessage, where the M2-2 checker takes over.
 *
 * A join goes to M1 as a request. M1 answers with `answerJoin`, and only then the phone gets
 * `joined` (or `bad_join`).
 *
 * With `netem` every phone link gets an up and a down queue of the M2-4 network emulator,
 * bound to its player number after the hello (`net.<p>.<up|down>.*`). Without settings the
 * queues hand every message on at once, so nothing changes. Loss is used only on `control`
 * (up) and `state` (down), as contracts/messages.md says. Admin links are never delayed.
 */
export const CLOSE = {
  adminReplaced: 4001,
  playerReplaced: 4002,
  rejected: 4003,
  /** From the phone: the player pressed "leave". */
  left: 4004,
} as const;

export interface WsOptions {
  registry: SessionRegistry;
  onMessage?: (session: Session, msg: unknown, bytes: number) => void;
  /**
   * M2-2 limits: called with the size of every message before it is decoded, also the
   * hello. False drops the message (the limiter answers the link itself).
   */
  admit?: (session: Session, bytes: number) => boolean;
  /** M2-2 codec. Default: MessagePack only. With `readable` a link may also speak JSON text. */
  codec?: Codec;
  /** PIN of the admin link. Default: none, every admin link is let in (tests, demos). */
  adminPin?: string;
  /** M2-4 network emulator settings for the phone links. Default: none, messages go at once. */
  netem?: NetemSettings;
  /** Clock and random numbers of the emulator queues (tests). */
  netemScheduler?: Scheduler;
  netemRandom?: () => number;
}

/** Emulator queues of one phone link. */
interface PhoneQueues {
  up: NetemQueue<{ buf: Buffer; isBinary: boolean }>;
  down: NetemQueue<Uint8Array | string>;
  unbind?: () => void;
}

export interface WsHandle {
  send(connId: number, msg: unknown): void;
  /** Bytes that are already encoded, so one state is encoded once for all phones (M2-3). */
  sendRaw(connId: number, bytes: Uint8Array): void;
  /** Bytes queued on this link and not sent yet (0 for an unknown link). M2-3 skips a slow phone with it. */
  buffered(connId: number): number;
  /**
   * M1's answer to a join: `joined {player, team, color}` or `error bad_join` to that player.
   * False when the player has no open link now (an accepted team is still kept for its return)
   * or when the team is not 0–3.
   */
  answerJoin(a: JoinAnswer): boolean;
  close(): void;
}

export function attachWebSockets(http: Server, opts: WsOptions): WsHandle {
  const { registry } = opts;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const links = new Map<number, WebSocket>();
  const codec = opts.codec ?? new Codec();
  /** Links that sent JSON text (readable form) get their answers as JSON text too. */
  const jsonLinks = new Set<number>();
  const phones = new Map<number, PhoneQueues>();
  let nextId = 1;

  http.on("upgrade", (req, socket, head) => {
    // Some addresses ("//") are not a URL and throw. Here nobody catches it, so it would stop the server.
    let path: string;
    try {
      path = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      return socket.destroy();
    }
    const role = path === "/ws" ? "player" : path === "/ws/admin" ? "admin" : null;
    if (!role) return socket.destroy();
    if (role === "admin" && !sameSite(req.headers.origin, req.headers.host)) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => accept(ws, role, req.socket.remoteAddress ?? ""));
  });

  function send(connId: number, msg: unknown): void {
    const ws = links.get(connId);
    if (!ws || ws.readyState !== ws.OPEN) return;
    const data = codec.encode(msg, jsonLinks.has(connId) ? "json" : "msgpack");
    const q = phones.get(connId);
    if (q) q.down.push(data, isType(msg, "state"));
    else ws.send(data);
  }

  /** M2-3 sends only the game state this way, so on a phone link it may be lost. */
  function sendRaw(connId: number, bytes: Uint8Array): void {
    const ws = links.get(connId);
    if (!ws || ws.readyState !== ws.OPEN) return;
    const q = phones.get(connId);
    if (q) q.down.push(bytes, true);
    else ws.send(bytes);
  }

  function phoneQueues(connId: number, ws: WebSocket, handle: (buf: Buffer, isBinary: boolean) => void): PhoneQueues {
    const options = { ordered: true, scheduler: opts.netemScheduler, random: opts.netemRandom };
    return {
      up: new NetemQueue(({ buf, isBinary }) => handle(buf, isBinary), options),
      // A message that waited may find the link closed or replaced: then it is gone, like on a real network.
      down: new NetemQueue((data) => {
        if (links.get(connId) === ws && ws.readyState === ws.OPEN) ws.send(data);
      }, options),
    };
  }

  /** Only a control may be lost on the way up. The type is read only when loss is set. */
  function droppableUp(q: PhoneQueues, buf: Buffer, isBinary: boolean): boolean {
    if (q.up.settings.lossPct <= 0) return false;
    const d = codec.decode(buf, !isBinary);
    return d.ok && isType(d.msg, "control");
  }

  function forget(connId: number): void {
    phones.get(connId)?.unbind?.();
    phones.delete(connId);
  }

  function buffered(connId: number): number {
    return links.get(connId)?.bufferedAmount ?? 0;
  }

  function joined(connId: number, player: number, team: number): void {
    send(connId, { t: "joined", player, team, color: TEAM_COLORS[team] });
  }

  function answerJoin(a: JoinAnswer): boolean {
    const team = a.team;
    const okTeam = typeof team === "number" && Number.isInteger(team) && team >= 0 && team < TEAM_COLORS.length;
    if (a.ok && !okTeam) return false;
    const link = registry.answerJoin(a);
    if (!link || !links.has(link.connId)) return false;
    if (a.ok) joined(link.connId, link.playerNo, team as number);
    else send(link.connId, { t: "error", reason: "bad_join", ref: "join" });
    return true;
  }

  function drop(connId: number, code: number, reason: string): void {
    const ws = links.get(connId);
    links.delete(connId);
    jsonLinks.delete(connId);
    forget(connId);
    ws?.close(code, reason);
  }

  function accept(ws: WebSocket, role: "player" | "admin", address: string): void {
    const connId = nextId++;
    links.set(connId, ws);
    // A message over maxPayload or a broken frame makes ws emit "error" and then close the
    // link itself (1009, 1002). Without a listener Node throws the error and the whole server
    // stops, so one bad phone could end the game for everybody.
    ws.on("error", () => {});
    let entered = false;
    const enter = () => {
      entered = true;
      const { replacedAdmin } = registry.open(connId, role);
      if (replacedAdmin !== undefined) drop(replacedAdmin, CLOSE.adminReplaced, "replaced by a new admin login");
    };
    if (role === "player" || opts.adminPin === undefined) enter();

    // M2-4: a phone link goes through the emulator queues; they follow the player number
    // from the hello on. Without settings they hand every message on at once.
    const q = role === "player" && opts.netem ? phoneQueues(connId, ws, handle) : undefined;
    if (q) phones.set(connId, q);

    ws.on("message", (data: RawData, isBinary: boolean) => {
      const buf = Buffer.isBuffer(data) ? data : Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
      if (q) q.up.push({ buf, isBinary }, droppableUp(q, buf, isBinary));
      else handle(buf, isBinary);
    });

    /** The first message of an admin link when there is a PIN. A wrong one closes the link. */
    function login(buf: Buffer, isBinary: boolean): void {
      if (links.get(connId) !== ws) return; // refused already
      const d = codec.decode(buf, !isBinary);
      if (d.ok && d.format === "json") jsonLinks.add(connId);
      if (d.ok && isType(d.msg, "login") && samePin((d.msg as { pin?: unknown }).pin, opts.adminPin!)) return enter();
      send(connId, { t: "error", reason: "bad_pin" });
      drop(connId, CLOSE.rejected, "bad_pin");
    }

    function handle(buf: Buffer, isBinary: boolean): void {
      if (!entered) return login(buf, isBinary);
      const bytes = buf.length;
      const session = registry.get(connId);
      if (!session) return;
      // M2-2: too big or too many messages are dropped before they are decoded.
      if (opts.admit && !opts.admit(session, bytes)) return;
      const d = codec.decode(buf, !isBinary);
      if (!d.ok) {
        send(connId, { t: "error", reason: "bad_message" });
        return;
      }
      if (d.format === "json") jsonLinks.add(connId);
      const msg = d.msg;
      session.msgsIn++;
      session.bytesIn += bytes;

      if (role === "admin" && isType(msg, "login")) return; // already in, or no PIN needed
      if (role === "player" && session.playerKey === undefined) return onHello(connId, msg, address);
      if (role === "player" && isType(msg, "join")) {
        // M2-2: the team must be 0–3 (contract); which team is free is M1's decision.
        if (checkFields(msg as Record<string, unknown>, PHONE_IN.join!.fields) || !registry.join(connId, (msg as { team?: unknown }).team)) {
          send(connId, { t: "error", reason: "bad_join" });
        }
        return;
      }
      opts.onMessage?.(session, msg, bytes);
    }

    ws.on("close", (code) => {
      if (links.get(connId) === ws) {
        links.delete(connId);
        jsonLinks.delete(connId);
        forget(connId);
      }
      registry.close(connId, role === "player" && code === CLOSE.left);
    });
  }

  function onHello(connId: number, msg: unknown, address: string): void {
    if (!isType(msg, "hello")) {
      send(connId, { t: "error", reason: "bad_hello" });
      return drop(connId, CLOSE.rejected, "bad_hello");
    }
    const m = msg as { key?: unknown; name?: unknown; code?: unknown };
    const r = registry.hello(connId, { playerKey: m.key, name: m.name, code: m.code }, address);
    if (!r.ok) {
      send(connId, { t: "error", reason: r.reason });
      return drop(connId, CLOSE.rejected, r.reason);
    }
    if (r.replacedConnId !== undefined) drop(r.replacedConnId, CLOSE.playerReplaced, "same player opened elsewhere");
    // From now on the link has the delay, jitter and loss of its player number.
    const q = phones.get(connId);
    if (q && opts.netem) {
      q.unbind?.();
      q.unbind = opts.netem.bind(r.playerNo, q);
    }
    send(connId, { t: "welcome", player: r.playerNo, returning: r.returning });
    // A player that comes back (reload, lost link) learns its team again without a new join.
    if (r.team !== undefined) joined(connId, r.playerNo, r.team);
  }

  return {
    send,
    sendRaw,
    buffered,
    answerJoin,
    close() {
      for (const ws of links.values()) ws.terminate();
      links.clear();
      for (const connId of [...phones.keys()]) forget(connId);
      wss.close();
    },
  };
}

function isType(msg: unknown, t: string): boolean {
  return typeof msg === "object" && msg !== null && (msg as { t?: unknown }).t === t;
}
