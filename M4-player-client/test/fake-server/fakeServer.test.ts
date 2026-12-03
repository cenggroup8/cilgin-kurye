import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { encode, decode } from '@msgpack/msgpack';
import { WebSocket } from 'ws';
import { attachFakePlayerServer, demoCode } from './fakeServer.ts';
import { DemoPhysics, PENALTY_TICKS } from './physics.ts';
import { recordedState, spawnPose, ticksPerSecond } from './recording.ts';

test('demo has a three-second countdown and a 45-second ride with fixed obstacles and scripted delivery', () => {
  const player = { name: 'Kurye', team: 2, findMeReadyAt: 0, penaltyTicks: 0, pose: spawnPose,
    control: { seq: 12, throttle: 1, brake: 0, steer: 0 } };
  const roundStart = 1;
  const playStart = roundStart + 3 * ticksPerSecond;
  const ride = (seconds: number) => recordedState(playStart + ticksPerSecond * seconds, roundStart, player);
  assert.equal(recordedState(0).phase, 'lobby');
  assert.equal(recordedState(roundStart, roundStart, player).countdownTicksLeft, 90);
  assert.equal(recordedState(playStart - 1, roundStart, player).countdownTicksLeft, 1);
  const playing = ride(0);
  assert.equal(playing.phase, 'playing');
  assert.equal(playing.remainingSeconds, 45);
  assert.deepEqual(playing.players[0].control, { player: 0, seq: 12, throttle: 1, brake: 0, steer: 0 });
  assert.deepEqual(playing.obstacles.map(({ type }) => type), ['puddle', 'heavy_traffic', 'accident', 'road_work']);
  assert.deepEqual(ride(44).obstacles, playing.obstacles);
  assert.deepEqual(ride(44).npcCars, playing.npcCars);
  assert.ok(playing.npcCars.every((car) => car.speed === 0));
  assert.equal(playing.players[0].delivery.hasPackage, false);
  assert.equal(ride(8).players[0].delivery.hasPackage, true);
  assert.notDeepEqual(ride(8).players[0].delivery.compassTarget, playing.players[0].delivery.compassTarget);
  assert.equal(ride(22).players[0].delivery.hasPackage, false);
  const ending = ride(45);
  assert.equal(ending.phase, 'ended');
  assert.equal(ending.remainingSeconds, 0);
  assert.deepEqual(ending.winners, [2]);
  assert.deepEqual(ending.scores[2], { team: 2, score: 10 });
  assert.equal(ride(100).phase, 'ended');
});

test('the scripted quake lasts two seconds in play', () => {
  const playStart = 3 * ticksPerSecond;
  const start = playStart + 30 * ticksPerSecond;
  const end = start + 2 * ticksPerSecond;
  assert.equal(recordedState(start - 1, 0).quake, null);
  assert.equal(recordedState(start, 0).quake?.startTick, start);
  assert.equal(recordedState(end - 1, 0).quake?.endTick, end);
  assert.equal(recordedState(end, 0).quake, null);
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

test('binary join, single-player limit, ordered controls and reconnect', { timeout: 4000 }, async (t) => {
  const server = createServer();
  const seen: number[] = [];
  const stop = attachFakePlayerServer(server, { onControl: (_, { seq }) => seen.push(seq) });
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
  const refusal = once(peer, 'message');
  peer.send(encode({ t: 'hello', key: 'peer', name: 'İkinci Kurye', code: demoCode }));
  const [refused] = await refusal;
  assert.deepEqual(decode(refused), { t: 'error', ref: 'hello', reason: 'full' });

  for (const seq of [1, 3, 2]) socket.send(encode({ t: 'control', seq, throttle: 1, brake: 0, steer: -1 }));
  socket.send(encode({ t: 'find_me' }));
  const state = await waitFor('state', ({ s }) => {
    const frame = s as ReturnType<typeof recordedState>;
    return frame.players[0]?.control.seq === 3 && frame.players[0].delivery.findMeCooldown > 0;
  });
  assert.equal((state.s as ReturnType<typeof recordedState>).players.length, 1);
  assert.equal(state.seq, (state.s as ReturnType<typeof recordedState>).tick);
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
});
