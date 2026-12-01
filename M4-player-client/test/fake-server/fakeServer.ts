import type { Server } from 'node:http';
import { decode, encode } from '@msgpack/msgpack';
import { WebSocket, WebSocketServer } from 'ws';
import type { Control } from '../../src/controls/controls.ts';
import { readDemoOptions, type DemoOptions } from '../../src/net/types.ts';
import { stepBike } from '../../src/predict/stub-bike.ts';
import { recordedState, replayFrame, spawnReplayBike, ticksPerSecond, updateReplayDelivery, type ReplayPlayer } from './recording.ts';

export const demoCode = '123456';
const teamColors = ['blue', 'green', 'purple', 'yellow'] as const;
const idleControl: Control = { seq: 0, throttle: 0, brake: 0, steer: 0 };

interface Options {
  delayMs?: number;
  loss?: number;
  onControl?: (player: number, control: Control) => void;
}

interface Player extends ReplayPlayer {
  link?: WebSocket;
  demo: DemoOptions;
  controlAt: number;
}

export function attachFakePlayerServer(http: Server, { delayMs = 0, loss = 0, onControl }: Options = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const known = new Map<string, Player>();
  const stateLinks = new Map<WebSocket, { player: Player; publish: (bytes: Uint8Array) => void }>();
  let tick = 0;
  let startedAt: number | undefined;
  const playback = setInterval(() => {
    if (stateLinks.size === 0) return;
    const replayTick = startedAt === undefined ? 0 : tick - startedAt;
    const { state, fallTicksLeft } = replayFrame(replayTick);
    const players = [...known.values()];
    for (const player of players) {
      const fallen = fallTicksLeft > 0;
      const paused = state.phase !== 'playing';
      const pose = { ...player.pose, fallen, paused };
      if (fallen || paused) player.control = { ...idleControl, seq: player.control.seq };
      if (tick - player.controlAt >= ticksPerSecond) player.control = { ...idleControl, seq: player.control.seq };
      player.pose = player.link && player.team !== undefined && !fallen && !paused
        ? stepBike(pose, player.control, 1 / ticksPerSecond)
        : { ...pose, speed: 0 };
      updateReplayDelivery(player);
    }
    const frames = new Map<boolean, Uint8Array>();
    for (const { player, publish } of stateLinks.values()) {
      const keep = player.demo.keepObstacles;
      let bytes = frames.get(keep);
      if (!bytes) {
        bytes = encode({ t: 'state', seq: tick, s: recordedState(tick, replayTick, players, keep) }, { ignoreUndefined: true });
        frames.set(keep, bytes);
      }
      publish(bytes);
    }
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
    const clearPending = () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
    };
    const send = (message: object) => {
      if (link.readyState === WebSocket.OPEN) link.send(encode(message, { ignoreUndefined: true }));
    };
    const simulate = (demo: DemoOptions, action: () => void) => {
      if (demo.lossPercent > 0 && Math.random() * 100 < demo.lossPercent) return;
      if (!demo.delayMs) return action();
      const timer = setTimeout(() => {
        pending.delete(timer);
        action();
      }, demo.delayMs);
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
        player = previous ?? {
          id: known.size, name: '', control: idleControl, controlAt: tick, pose: spawnReplayBike(known.size),
          connected: true, findMeReadyAt: 0, hasPackage: false, score: 0,
          demo: { delayMs, lossPercent: loss * 100, keepObstacles: false },
        };
        player.link = link;
        player.connected = true;
        player.name = name.trim().slice(0, 24);
        player.control = idleControl;
        known.set(key, player);
        send({ t: 'welcome', player: player.id, returning: previous !== undefined });
        if (player.team !== undefined) sendJoined(player, player.team);
        const session = player;
        stateLinks.set(link, { player, publish: (bytes) => simulate(session.demo, () => {
          if (link.readyState === WebSocket.OPEN) link.send(bytes);
        }) });
        return;
      }
      if (player.link !== link) return;
      if (message.t === 'demo_options') {
        const options = readDemoOptions(message);
        if (options) {
          if (player.demo.delayMs !== options.delayMs || player.demo.lossPercent !== options.lossPercent) {
            clearPending();
          }
          player.demo = options;
        }
        return send({ t: 'demo_options', ...player.demo });
      }
      if (message.t === 'join') {
        const { team } = message;
        if (typeof team !== 'number' || !Number.isInteger(team) || team < 0 || team > 3) {
          return send({ t: 'error', reason: 'bad_join', ref: 'join' });
        }
        const phase = startedAt === undefined ? 'lobby' : replayFrame(tick - startedAt).state.phase;
        if (player.team !== undefined && player.team !== team && ['playing', 'countdown'].includes(phase)) {
          return send({ t: 'error', reason: 'bad_join', ref: 'join' });
        }
        if (player.team !== team) player.pose = spawnReplayBike(player.id, team);
        player.team = team;
        if (startedAt === undefined || phase === 'ended') {
          startedAt = tick;
          for (const session of known.values()) {
            session.pose = spawnReplayBike(session.id, session.team);
            session.control = { ...idleControl, seq: session.control.seq };
            session.findMeReadyAt = 0;
            session.hasPackage = false;
            session.score = 0;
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
        simulate(session.demo, () => {
          if (session.link !== link || link.readyState !== WebSocket.OPEN || seq <= session.control.seq) return;
          session.control = { seq, throttle, brake, steer };
          session.controlAt = tick;
          onControl?.(session.id, session.control);
        });
      }
    });

    link.on('close', () => {
      if (player?.link === link) {
        player.link = undefined;
        player.connected = false;
      }
      stateLinks.delete(link);
      clearInterval(pings);
      clearPending();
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
