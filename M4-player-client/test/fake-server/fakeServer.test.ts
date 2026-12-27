import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { encode, decode } from '@msgpack/msgpack';
import { WebSocket } from 'ws';
import { attachFakePlayerServer, demoCode } from './fakeServer.ts';
import { DemoPhysics, PENALTY_TICKS } from './physics.ts';
import { recordedState, recordingTicks, replayFrame, spawnReplayBike, ticksPerSecond } from './recording.ts';

test('demo follows countdown, driving, a road closure and results', () => {
  const players = [{ id: 1, name: 'Kurye', team: 2, connected: true, findMeReadyAt: 0, penaltyTicks: 0, pose: spawnReplayBike(1),
    control: { seq: 12, throttle: 1, brake: 0, steer: 0 }, hasPackage: false, score: 0 }];
  const states = Array.from({ length: recordingTicks }, (_, tick) => recordedState(tick, tick, players));
  assert.deepEqual(new Set(states.map(({ phase }) => phase)), new Set(['lobby', 'countdown', 'playing', 'ended']));
  assert.equal(states.find(({ phase }) => phase === 'countdown')?.countdownTicksLeft, 180);
  assert.ok(states.some((state) => state.obstacles.length > 0));
  assert.ok(states.every((state) => !state.players[0].delivery.hasPackage));
  assert.deepEqual(states[0].players[0].control, { player: 1, seq: 12, throttle: 1, brake: 0, steer: 0 });
  const ending = states.at(-1);
  assert.ok(ending?.phase === 'ended');
  assert.deepEqual(ending.winners, [0, 1, 2, 3]);
  assert.deepEqual(ending.scores[0], { team: 0, score: 0 });
  assert.equal(recordedState(recordingTicks * 2, recordingTicks * 2, players).phase, 'ended');
});

test('the recorded quake lasts two seconds in play', () => {
  const states = Array.from({ length: recordingTicks }, (_, tick) => recordedState(tick, tick, []));
  const start = states.findIndex((state) => state.quake?.active);
  assert.ok(start > 0);
  const end = states[start]!.quake!.endTick;
  assert.equal(end - start, 2 * ticksPerSecond);
  assert.equal(states[start - 1]!.phase, 'playing');
  assert.equal(states[end]!.phase, 'playing');
  assert.equal(replayFrame(start).elapsed, 0);
});

const gas = (seq: number) => ({ seq, throttle: 1, brake: 0, steer: 0 });
const calm = { obstacles: [], cars: [], quake: null };

test('demo riders are stopped by buildings and fall when they hit them fast', () => {
  const physics = new DemoPhysics();
  physics.spawn(0, { x: 50, z: 1.75, heading: 180 });
  let tick = 0;
  for (; tick < 60 && !physics.pose(0)!.fallen; tick++) physics.step(tick, [{ id: 0, control: gas(tick + 1) }], calm, false);
  const down = physics.pose(0)!;
  assert.ok(down.fallen, 'falls on the building south of the road');
  assert.ok(down.z < 12, `stays out of the building (z ${down.z.toFixed(1)})`);
  assert.equal(physics.penaltyTicks(0, tick), PENALTY_TICKS - 1);
  for (let i = 0; i < PENALTY_TICKS; i++, tick++) physics.step(tick, [{ id: 0, control: gas(tick + 1) }], calm, false);
  assert.equal(physics.pose(0)!.fallen, false);
});

test('demo quake drops every rider for the penalty, reverse works on the brake', () => {
  const physics = new DemoPhysics();
  physics.spawn(0, { x: 30, z: 1.75, heading: 90 });
  physics.spawn(1, { x: 60, z: 1.75, heading: 90 });
  const riders = (tick: number) => [0, 1].map((id) => ({ id, control: gas(tick + 1) }));
  const quake = { obstacles: [], cars: [], quake: { centerX: 120, centerZ: 7, radius: 500, magnitude: 6 } };
  physics.step(0, riders(0), quake, true);
  assert.ok(physics.pose(0)!.fallen && physics.pose(1)!.fallen);
  assert.equal(physics.penaltyTicks(1, 0), PENALTY_TICKS);
  for (let tick = 1; tick <= PENALTY_TICKS; tick++) physics.step(tick, riders(tick), calm, false);
  assert.equal(physics.pose(0)!.fallen, false);
  const back = { seq: 0, throttle: 0, brake: 1, steer: 0 };
  for (let tick = 100; tick < 160; tick++) physics.step(tick, [{ id: 0, control: { ...back, seq: tick } }], calm, false);
  assert.ok(physics.pose(0)!.speed < -0.5, 'reverses after holding the brake');
});

test('single-player join, ordered controls, playback, ping and reconnection', { timeout: 4000 }, async (t) => {
  const server = createServer();
  const seen: number[] = [];
  const stop = attachFakePlayerServer(server, { presentation: true, onControl: (_, { seq }) => seen.push(seq) });
  server.listen(0, '127.0.0.1');
  t.after(() => { stop(); server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
  t.after(() => socket.terminate());
  await once(socket, 'open');
  const messages: Record<string, unknown>[] = [];
  socket.on('message', (bytes: Buffer) => messages.push(decode(bytes) as Record<string, unknown>));
  async function waitFor(type: string, predicate = (_: Record<string, unknown>) => true) {
    let message = messages.find((item) => item.t === type && predicate(item));
    while (!message) {
      await once(socket, 'message');
      message = messages.find((item) => item.t === type && predicate(item));
    }
    return message;
  }
  socket.send(encode({ t: 'hello', key: 'test', name: 'Kurye', code: demoCode }));
  assert.equal((await waitFor('welcome')).returning, false);
  const lobby = await waitFor('state');
  assert.equal((lobby.s as ReturnType<typeof recordedState>).phase, 'lobby');
  socket.send(encode({ t: 'join', team: 2 }));
  assert.equal((await waitFor('joined')).color, 'purple');

  const peer = new WebSocket(socket.url);
  t.after(() => peer.terminate());
  await once(peer, 'open');
  const peerError = once(peer, 'message');
  const peerClosed = once(peer, 'close');
  peer.send(encode({ t: 'hello', key: 'peer', name: 'İkinci Kurye', code: demoCode }));
  assert.deepEqual(decode((await peerError)[0]), { t: 'error', reason: 'full', ref: 'hello' });
  assert.equal((await peerClosed)[0], 4003);

  for (const seq of [1, 3, 2]) socket.send(encode({ t: 'control', seq, throttle: 1, brake: 0, steer: -1 }));
  socket.send(encode({ t: 'find_me' }));
  const state = await waitFor('state', ({ s }) => {
    const [rider] = (s as ReturnType<typeof recordedState>).players;
    return rider?.control.seq === 3 && rider.delivery.findMeCooldown > 0;
  });
  const playback = state.s as ReturnType<typeof recordedState>;
  assert.equal(state.seq, playback.tick);
  assert.equal(playback.players.length, 1);
  assert.deepEqual(seen, [1, 3]);
  const ping = await waitFor('ping');
  assert.equal(ping.id, 1);
  assert.equal(typeof ping.st, 'number');
  assert.ok(messages.filter(({ t }) => t === 'state').length >= 10);

  const replacement = new WebSocket(socket.url);
  t.after(() => replacement.terminate());
  await once(replacement, 'open');
  const restored: unknown[] = [];
  const joined = new Promise<void>((resolve) => replacement.on('message', (bytes: Buffer) => {
    const message = decode(bytes) as Record<string, unknown>;
    restored.push(message);
    if (message.t === 'joined') resolve();
  }));
  const closed = once(socket, 'close');
  replacement.send(encode({ t: 'hello', key: 'test', name: 'Kurye', code: demoCode }));
  await joined;
  assert.deepEqual(restored, [
    { t: 'welcome', player: 0, returning: true },
    { t: 'joined', player: 0, team: 2, color: 'purple' },
  ]);
  assert.equal((await closed)[0], 4002);
  const resumed = new Promise<void>((resolve) => replacement.on('message', (bytes: Buffer) => {
    const message = decode(bytes) as Record<string, unknown>;
    if (message.t !== 'state') return;
    const s = message.s as ReturnType<typeof recordedState>;
    if (s.players[0]?.control.seq === 1) resolve();
  }));
  replacement.send(encode({ t: 'control', seq: 1, throttle: 0, brake: 1, steer: 0 }));
  await resumed;
  assert.deepEqual(seen, [1, 3, 1]);

  const disconnected = once(replacement, 'close');
  replacement.close();
  await disconnected;

  const next = new WebSocket(socket.url);
  t.after(() => next.terminate());
  await once(next, 'open');
  const freshMatch = new Promise<void>((resolve, reject) => {
    next.on('message', (bytes: Buffer) => {
      const message = decode(bytes) as Record<string, unknown>;
      if (message.t === 'error') reject(new Error(String(message.reason)));
      if (message.t === 'welcome') {
        assert.equal(message.returning, false);
        assert.equal(message.player, 0);
      }
      if (message.t === 'state') {
        const s = message.s as ReturnType<typeof recordedState>;
        assert.equal(s.phase, 'lobby');
        assert.deepEqual(s.players, []);
        resolve();
      }
    });
  });
  next.send(encode({ t: 'hello', key: 'peer', name: 'İkinci Kurye', code: demoCode }));
  await freshMatch;
});
