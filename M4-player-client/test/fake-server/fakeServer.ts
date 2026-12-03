import type { Server } from 'node:http';
import { decode, encode } from '@msgpack/msgpack';
import { WebSocket, WebSocketServer } from 'ws';
import type { Control } from '../../src/controls/controls.ts';
import { CLOSE, TEAM_COLORS } from '../../src/net/types.ts';
import { DemoPhysics } from './physics.ts';
import { recordedState, spawnPose, ticksPerSecond, type ReplayPlayer } from './recording.ts';

export const demoCode = '123456';
const idleControl: Control = { seq: 0, throttle: 0, brake: 0, steer: 0 };

interface Options {
  delayMs?: number;
  loss?: number;
  onControl?: (player: number, control: Control) => void;
}

interface Player extends ReplayPlayer {
  key: string;
  link?: WebSocket;
  controlAt: number;
  queue: Control[];
  received: number;
}

export function attachFakePlayerServer(http: Server, { delayMs = 0, loss = 0, onControl }: Options = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const physics = new DemoPhysics();
  let rider: Player | undefined;
  let tick = 0;
  let startedAt: number | undefined;

  function publishTick() {
    const now = tick++;
    const player = rider;
    const link = player?.link;
    if (!player || !link) return;
    const scene = recordedState(now, startedAt);
    if (scene.phase === 'playing') {
      player.control = player.queue.shift() ?? player.control;
      const stale = now - player.controlAt >= ticksPerSecond;
      const control = stale ? { ...idleControl, seq: player.control.seq } : player.control;
      physics.step(now, [{ id: 0, control }], {
        obstacles: scene.obstacles,
        cars: scene.npcCars.map((car) => ({ ...car, length: car.size, width: 2 })),
        quake: scene.quake,
      }, scene.quake?.startTick === now);
      player.pose = physics.pose(0) ?? player.pose;
      player.penaltyTicks = physics.penaltyTicks(0, now);
    } else {
      player.control = player.queue.at(-1) ?? player.control;
      player.queue.length = 0;
    }
    const bytes = encode({ t: 'state', seq: now, s: recordedState(now, startedAt, player) }, { ignoreUndefined: true });
    simulate(link, () => link.send(bytes));
  }
  const clockStarted = performance.now();
  const playback = setInterval(() => {
    const due = Math.floor((performance.now() - clockStarted) * ticksPerSecond / 1000);
    // Recover the match clock after sleep without simulating the entire gap.
    tick = Math.max(tick, due - 4);
    while (tick < due) publishTick();
  }, 5);

  // Only the standalone controls diagnostic uses delayed/dropped gameplay messages.
  const timers = new Set<ReturnType<typeof setTimeout>>();
  function simulate(link: WebSocket, action: () => void) {
    if (loss > 0 && Math.random() < loss) return;
    if (!delayMs) {
      if (link.readyState === WebSocket.OPEN) action();
      return;
    }
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (link.readyState === WebSocket.OPEN) action();
    }, delayMs);
    timers.add(timer);
  }

  http.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (link) => wss.emit('connection', link));
  });

  wss.on('connection', (link: WebSocket) => {
    let pingId = 0;
    const send = (message: object) => {
      if (link.readyState === WebSocket.OPEN) link.send(encode(message));
    };
    const sendJoined = (team: number) => send({ t: 'joined', player: 0, team, color: TEAM_COLORS[team] });
    const refuse = (reason: string) => {
      send({ t: 'error', reason, ref: 'hello' });
      link.close(CLOSE.rejected, reason);
    };
    const pings = setInterval(() => {
      if (rider?.link === link) send({ t: 'ping', id: ++pingId, st: Date.now() });
    }, 500);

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

      const player = rider;
      if (player?.link !== link) {
        const { t, key, name, code } = message;
        if (t !== 'hello' || typeof key !== 'string' || !key || key.length > 64 ||
            typeof name !== 'string' || !name.trim()) return refuse('bad_hello');
        if (code !== demoCode) return refuse('bad_code');
        const returning = player?.key === key;
        if (!returning && player?.link) return refuse('full');
        const previousLink = player?.link;
        if (returning) {
          rider = player;
        } else {
          startedAt = undefined;
          rider = {
            key, name: '', control: idleControl, controlAt: tick, pose: spawnPose,
            penaltyTicks: 0, queue: [], received: 0, findMeReadyAt: 0,
          };
        }
        rider.link = link;
        rider.name = name.trim().slice(0, 24);
        rider.control = { ...idleControl, seq: rider.control.seq };
        rider.controlAt = tick;
        rider.queue.length = 0;
        rider.received = 0;
        previousLink?.close(CLOSE.playerReplaced, 'same player opened elsewhere');
        send({ t: 'welcome', player: 0, returning });
        if (rider.team !== undefined) sendJoined(rider.team);
        return;
      }

      if (message.t === 'join') {
        const { team } = message;
        const phase = recordedState(tick, startedAt).phase;
        if (typeof team !== 'number' || !Number.isInteger(team) || team < 0 || team > 3 ||
            (phase !== 'lobby' && phase !== 'ended' && player.team !== team)) {
          return send({ t: 'error', reason: 'bad_join', ref: 'join' });
        }
        player.team = team;
        if (phase === 'lobby' || phase === 'ended') {
          // Start after the currently published tick so the first frame is the full countdown.
          startedAt = tick;
          physics.spawn(0, spawnPose);
          player.pose = spawnPose;
          player.penaltyTicks = 0;
          player.queue.length = 0;
          player.control = { ...idleControl, seq: player.control.seq };
          player.findMeReadyAt = 0;
        }
        return sendJoined(team);
      }
      if (message.t === 'find_me' && player.team !== undefined && tick >= player.findMeReadyAt) {
        player.findMeReadyAt = tick + 5 * ticksPerSecond;
      }
      if (message.t === 'control' && player.team !== undefined) {
        if (message.player !== undefined && message.player !== 0) {
          return send({ t: 'error', reason: 'not_your_player', ref: 'control' });
        }
        const { seq, throttle, brake, steer } = message;
        if (!inRange(seq, 1, Number.MAX_SAFE_INTEGER) || !Number.isSafeInteger(seq) ||
            !inRange(throttle, 0, 1) || !inRange(brake, 0, 1) || !inRange(steer, -1, 1)) return;
        simulate(link, () => {
          if (player.link !== link || seq <= player.received) return;
          const control = { seq, throttle, brake, steer };
          player.received = seq;
          player.queue.push(control);
          // Keep a few inputs for jitter without letting old input build up.
          if (player.queue.length > 4) player.queue.shift();
          player.controlAt = tick;
          onControl?.(0, control);
        });
      }
    });

    link.on('close', () => {
      if (rider?.link === link) rider.link = undefined;
      clearInterval(pings);
    });
  });
  return () => {
    clearInterval(playback);
    for (const timer of timers) clearTimeout(timer);
    for (const link of wss.clients) link.terminate();
    wss.close();
  };
}

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max;
}
