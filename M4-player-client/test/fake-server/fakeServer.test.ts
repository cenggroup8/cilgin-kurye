import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { encode, decode } from '@msgpack/msgpack';
import { WebSocket } from 'ws';
import { attachFakePlayerServer, demoCode } from './fakeServer.ts';
import { recordedState, recordingTicks, spawnReplayBike, ticksPerSecond } from './recording.ts';

test('demo follows countdown, driving, a road closure and results', () => {
  const players = [{ id: 1, name: 'Kurye', team: 2, connected: true, findMeReadyAt: 0, pose: spawnReplayBike(1),
    control: { seq: 12, throttle: 1, brake: 0, steer: 0 }, hasPackage: false, score: 0 }];
  const states = Array.from({ length: recordingTicks }, (_, tick) => recordedState(tick, tick, players));
  assert.deepEqual(new Set(states.map(({ phase }) => phase)), new Set(['lobby', 'countdown', 'playing', 'ended']));
  assert.equal(states.find(({ phase }) => phase === 'countdown')?.countdownTicksLeft, 90);
  assert.ok(states.some((state) => state.obstacles.length > 0));
  assert.ok(states.every((state) => !state.players[0].delivery.hasPackage));
  assert.deepEqual(states[0].players[0].control, { player: 1, seq: 12, throttle: 1, brake: 0, steer: 0 });
  const ending = states.at(-1);
  assert.ok(ending?.phase === 'ended');
  assert.deepEqual(ending.winners, [0, 1, 2, 3]);
  assert.deepEqual(ending.scores[0], { team: 0, score: 0 });
  assert.equal(recordedState(recordingTicks * 2, recordingTicks * 2, players).phase, 'ended');
});

test('quake, fall and driving recovery share the same demo tick boundaries', () => {
  const players = [{ id: 0, name: 'Kurye', team: 0, connected: true, findMeReadyAt: 0,
    pose: spawnReplayBike(0), control: { seq: 0, throttle: 0, brake: 0, steer: 0 }, hasPackage: false, score: 0 }];
  const states = Array.from({ length: recordingTicks }, (_, tick) => recordedState(tick, tick, players));
  const start = states.findIndex((state) => state.quake?.active);
  assert.ok(start > 0);
  const end = states[start]!.quake!.endTick;
  assert.equal(end - start, 2 * ticksPerSecond);
  assert.equal(states[start - 1]!.phase, 'playing');
  assert.equal(states[end]!.phase, 'playing');
  for (const state of states) {
    const affected = state.tick >= start && state.tick < end;
    const rider = state.players[0]!;
    assert.equal(Boolean(state.quake?.active), affected);
    assert.equal(rider.pose.fallen, affected);
    assert.equal(rider.penaltySeconds, affected ? (end - state.tick) / ticksPerSecond : 0);
  }
});

test('binary join, ordered controls, state playback and ping', { timeout: 4000 }, async (t) => {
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
  peer.send(encode({ t: 'hello', key: 'peer', name: 'İkinci Kurye', code: demoCode }));
  peer.send(encode({ t: 'join', team: 3 }));
  for (const seq of [1, 3, 2]) socket.send(encode({ t: 'control', seq, throttle: 1, brake: 0, steer: -1 }));
  socket.send(encode({ t: 'find_me' }));
  const peerState = await new Promise<Record<string, unknown>>((resolve) => {
    peer.on('message', (bytes: Buffer) => {
      const message = decode(bytes) as Record<string, unknown>;
      if (message.t !== 'state') return;
      const s = message.s as ReturnType<typeof recordedState>;
      if (s.players.some(({ team }) => team === 3) && s.players[0]?.control.seq === 3 &&
          s.players[0].delivery.findMeCooldown > 0) resolve(message);
    });
  });
  const state = await waitFor('state', ({ seq }) => seq === peerState.seq);
  assert.deepEqual(state, peerState);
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
