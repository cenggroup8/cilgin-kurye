import type { Server } from 'node:http';
import { decode, encode } from '@msgpack/msgpack';
import { WebSocket, WebSocketServer } from 'ws';
import type { Control } from '../../src/controls/controls.ts';
import { stepBike } from '../../src/predict/stub-bike.ts';
import { recordedState, replayFrame, spawnReplayBike, ticksPerSecond, type ReplayPlayer } from './recording.ts';

export const demoCode = '123456';
const teamColors = ['blue', 'green', 'purple', 'yellow'] as const;
const idleControl: Control = { seq: 0, throttle: 0, brake: 0, steer: 0 };

interface Options {
  delayMs?: number;
  loss?: number;
  onControl?: (player: number, control: Control) => void;
}

interface Player extends Omit<ReplayPlayer, 'connected'> {
  link?: WebSocket;
}

export function attachFakePlayerServer(http: Server, { delayMs = 0, loss = 0, onControl }: Options = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const known = new Map<string, Player>();
  const stateLinks = new Map<WebSocket, (bytes: Uint8Array) => void>();
  let tick = 0;
  let startedAt: number | undefined;
  const playback = setInterval(() => {
    if (stateLinks.size === 0) return;
    const replayTick = startedAt === undefined ? 0 : tick - startedAt;
    const { state, fallTicksLeft } = replayFrame(replayTick);
    const players = Array.from(known.values(), (player) => {
      const fallen = fallTicksLeft > 0;
      const paused = state.phase !== 'playing';
      const pose = { ...player.pose, fallen, paused };
      if (fallen || paused) player.control = { ...idleControl, seq: player.control.seq };
      player.pose = player.link && player.team !== undefined && !fallen && !paused
        ? stepBike(pose, player.control, 1 / ticksPerSecond)
        : { ...pose, speed: 0 };
      return { ...player, connected: player.link !== undefined };
    });
    const bytes = encode({ t: 'state', seq: tick, s: recordedState(tick, replayTick, players) }, { ignoreUndefined: true });
    for (const publish of stateLinks.values()) publish(bytes);
    tick++;
  }, 1000 / ticksPerSecond);
  http.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (link) => wss.emit('connection', link));
  });

  wss.on('connection', (link: WebSocket) => {
    let player: Player | undefined;
    let pingId = 0;
    const pending = new Set<ReturnType<typeof setTimeout>>();
    const send = (message: object) => {
      if (link.readyState === WebSocket.OPEN) link.send(encode(message, { ignoreUndefined: true }));
    };
    const simulate = (action: () => void) => {
      if (loss > 0 && Math.random() < loss) return;
      if (!delayMs) return action();
      const timer = setTimeout(() => {
        pending.delete(timer);
        action();
      }, delayMs);
      pending.add(timer);
    };
    const pings = setInterval(() => {
      if (player) send({ t: 'ping', id: ++pingId, st: Date.now() });
    }, 500);

    const sendJoined = (session: Player, team: number) =>
      send({ t: 'joined', player: session.id, team, color: teamColors[team] });
    const refuseHello = (reason: string) => {
      send({ t: 'error', reason, ref: 'hello' });
      link.close(4003, reason);
    };
    link.on('error', () => link.terminate());
    link.on('message', (bytes, binary) => {
      if (!binary || !Buffer.isBuffer(bytes)) return;
      let message: Record<string, unknown>;
      try {
        const data = decode(bytes);
        if (!data || typeof data !== 'object') return;
        message = data as Record<string, unknown>;
      } catch {
        send({ t: 'error', reason: 'bad_message' });
        return;
      }
      if (!player) {
        const { t, key, name, code } = message;
        if (t !== 'hello' || typeof key !== 'string' || !key || key.length > 64 ||
            typeof name !== 'string' || !name.trim()) {
          return refuseHello('bad_hello');
        }
        if (code !== demoCode) return refuseHello('bad_code');
        const previous = known.get(key);
        if (!previous && known.size >= 8) return refuseHello('full');
        if (previous?.link) {
          stateLinks.delete(previous.link);
          previous.link.close(4002, 'same player opened elsewhere');
        }
        player = previous ?? { id: known.size, name: '', control: idleControl, pose: spawnReplayBike(known.size), findMeReadyAt: 0 };
        player.link = link;
        player.name = name.trim().slice(0, 24);
        player.control = idleControl;
        known.set(key, player);
        send({ t: 'welcome', player: player.id, returning: previous !== undefined });
        if (player.team !== undefined) sendJoined(player, player.team);
        stateLinks.set(link, (bytes) => simulate(() => {
          if (link.readyState === WebSocket.OPEN) link.send(bytes);
        }));
        return;
      }
      if (player.link !== link) return;
      if (message.t === 'join') {
        const { team } = message;
        if (typeof team !== 'number' || !Number.isInteger(team) || team < 0 || team > 3) {
          return send({ t: 'error', reason: 'bad_join', ref: 'join' });
        }
        player.team = team;
        if (startedAt === undefined || replayFrame(tick - startedAt).state.phase === 'ended') {
          startedAt = tick;
          for (const session of known.values()) {
            session.pose = spawnReplayBike(session.id);
            session.control = { ...idleControl, seq: session.control.seq };
            session.findMeReadyAt = 0;
          }
        }
        return sendJoined(player, team);
      }
      if (message.t === 'find_me' && player.team !== undefined && tick >= player.findMeReadyAt) {
        player.findMeReadyAt = tick + 5 * ticksPerSecond;
      }
      if (message.t === 'control' && player.team !== undefined) {
        if (message.player !== undefined && message.player !== player.id) {
          return send({ t: 'error', reason: 'not_your_player', ref: 'control' });
        }
        const { seq, throttle, brake, steer } = message;
        if (!inRange(seq, 1, Number.MAX_SAFE_INTEGER) || !Number.isSafeInteger(seq) ||
            !inRange(throttle, 0, 1) || !inRange(brake, 0, 1) || !inRange(steer, -1, 1)) return;
        const session = player;
        simulate(() => {
          if (session.link !== link || link.readyState !== WebSocket.OPEN || seq <= session.control.seq) return;
          session.control = { seq, throttle, brake, steer };
          onControl?.(session.id, session.control);
        });
      }
    });

    link.on('close', () => {
      if (player?.link === link) player.link = undefined;
      stateLinks.delete(link);
      clearInterval(pings);
      for (const timer of pending) clearTimeout(timer);
    });
  });
  return () => {
    clearInterval(playback);
    for (const link of wss.clients) link.terminate();
    wss.close();
  };
}

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max;
}
