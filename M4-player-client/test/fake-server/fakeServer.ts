import type { Server } from 'node:http';
import { decode, encode } from '@msgpack/msgpack';
import { WebSocket, WebSocketServer } from 'ws';
import type { Control } from '../../src/controls/controls.ts';
import { DemoPhysics } from './physics.ts';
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
  /** Controls not used yet; one is used per tick, the way the phone predicts them. */
  queue?: Control[];
  received?: number;
}

/** Keeps a small buffer for network jitter; a longer queue means the phone is too far ahead. */
const MAX_QUEUED = 4;

function nextControl(player: Player): Control {
  const queue = player.queue ?? [];
  while (queue.length > MAX_QUEUED) queue.shift();
  const next = queue.shift();
  if (next) player.control = next;
  return player.control;
}

export function attachFakePlayerServer(http: Server, { delayMs = 0, loss = 0, onControl }: Options = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const known = new Map<string, Player>();
  const stateLinks = new Map<WebSocket, (bytes: Uint8Array) => void>();
  let tick = 0;
  let startedAt: number | undefined;
  const physics = new DemoPhysics();
  const spawn = (player: Player) => {
    player.pose = spawnReplayBike(player.id);
    player.penaltyTicks = 0;
    physics.spawn(player.id, player.pose);
  };
  const playback = setInterval(() => {
    if (stateLinks.size === 0) return;
    const replayTick = startedAt === undefined ? 0 : tick - startedAt;
    const { state, elapsed } = replayFrame(replayTick);
    const riders = Array.from(known.values()).filter((player) => player.team !== undefined);
    for (const player of riders) if (!physics.has(player.id)) spawn(player);
    if (state.phase === 'playing') {
      const scene = recordedState(tick, replayTick, []);
      physics.step(tick, riders.map((player) => ({
        id: player.id, control: player.link ? nextControl(player) : { ...idleControl, seq: player.control.seq },
      })), {
        obstacles: scene.obstacles,
        cars: scene.npcCars.map((car) => ({ ...car, length: car.size, width: 2 })),
        quake: scene.quake && { centerX: scene.quake.centerX, centerZ: scene.quake.centerZ, radius: scene.quake.radius, magnitude: scene.quake.magnitude },
      }, 'quake' in state && elapsed === 0);
    } else {
      physics.hold();
      for (const player of riders) {
        player.control = player.queue?.at(-1) ?? player.control;
        player.queue = [];
      }
    }
    const players = Array.from(known.values(), (player) => {
      player.pose = physics.pose(player.id) ?? player.pose;
      player.penaltyTicks = physics.penaltyTicks(player.id, tick);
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
        player = previous ?? { id: known.size, name: '', control: idleControl, pose: spawnReplayBike(known.size), penaltyTicks: 0, findMeReadyAt: 0 };
        player.link = link;
        player.name = name.trim().slice(0, 24);
        player.control = idleControl;
        player.queue = [];
        player.received = 0;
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
            if (session.team !== undefined) spawn(session);
            session.control = { ...idleControl, seq: session.control.seq };
            session.queue = [];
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
          if (session.link !== link || link.readyState !== WebSocket.OPEN || seq <= (session.received ?? 0)) return;
          const control = { seq, throttle, brake, steer };
          session.received = seq;
          (session.queue ??= []).push(control);
          onControl?.(session.id, control);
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
