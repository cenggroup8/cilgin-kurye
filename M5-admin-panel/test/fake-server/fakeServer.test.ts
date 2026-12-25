import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { decode, encode } from '@msgpack/msgpack';
import { WebSocket } from 'ws';
import { AdminConnection, type AdminUpdate } from '../../src/comm/connection.ts';
import { segmentToWorld } from '../../src/map/city.ts';
import { DEMO_PARAMS } from './demoParams.ts';
import { attachFakeServer, METRICS_MS, STATE_MS, type FakeServerOptions } from './fakeServer.ts';
import { makeRecording, queuesAt } from './recording.ts';

test('the snapshot has the fixed demo parameter list, the state, metrics, board data and the log', { timeout: 5000 }, async (t) => {
  const { connection, fake } = await setup(t, { phase: 'playing' });
  for (let i = 0; i < 20; i++) fake.step(STATE_MS);
  const snapshot = await next(connection, (e) => e.t === 'snapshot', () => connection.start());
  assert.ok(snapshot.t === 'snapshot');
  assert.deepEqual(snapshot.params, DEMO_PARAMS);
  assert.deepEqual(snapshot.params.find((p) => p.name === 'game.bots'),
    { name: 'game.bots', group: 'game', label: 'Bots that fill empty places at the start', integer: true, value: 8, min: 0, max: 8 });
  assert.equal(snapshot.state.phase, 'playing');
  assert.equal(snapshot.state.players.length, 8);
  assert.ok(snapshot.metrics.some((m) => m.name === 'net.0.ping_ms'));
  assert.ok(snapshot.board.connected);
  assert.ok(snapshot.board.samples.some((m) => m.name === 'board.accel_g'));
  assert.ok(snapshot.events.length > 0);
});

test('param_set: ok and a param notice for a good value, the M1-5 errors for wrong ones', { timeout: 5000 }, async (t) => {
  const { connection, fake } = await setup(t);
  const updates: AdminUpdate[] = [];
  connection.subscribe((e) => updates.push(e));
  await connected(connection);
  const set = (name: string, value: number) => connection.command({ name: 'param_set', args: { name, value } });
  assert.deepEqual(await set('physics.grip', 0.8), { ok: true });
  assert.deepEqual(await set('physics.grip', 7), { ok: false, error: 'out_of_range' });
  assert.deepEqual(await set('game.bots', 2.5), { ok: false, error: 'bad_value' });
  assert.deepEqual(await set('physics.nothing', 1), { ok: false, error: 'unknown_param' });
  assert.equal(fake.param('physics.grip')?.value, 0.8);
  assert.deepEqual(updates.filter((e) => e.t === 'param'), [{ t: 'param', name: 'physics.grip', value: 0.8 }]);
  assert.deepEqual(updates.flatMap((e) => e.t === 'mark' ? [e.mark.name] : []), ['physics.grip']);

  const list = next(connection, (e) => e.t === 'params');
  assert.deepEqual(await connection.command({ name: 'param_reset' }), { ok: true });
  const reset = await list;
  assert.ok(reset.t === 'params');
  assert.equal(reset.list.find((p) => p.name === 'physics.grip')?.value, 1);
});

test('demo page: a command from outside reaches the admin page, and the traffic is reported', { timeout: 5000 }, async (t) => {
  const traffic: { direction: 'in' | 'out'; message: any }[] = [];
  const { connection, fake } = await setup(t, { phase: 'playing', onTraffic: (direction, message) => traffic.push({ direction, message }) });
  const updates: AdminUpdate[] = [];
  connection.subscribe((e) => updates.push(e));
  await connected(connection);
  assert.ok(traffic.some((x) => x.direction === 'in' && x.message.t === 'snapshot_get'), 'the page asked for the snapshot');
  assert.ok(traffic.some((x) => x.direction === 'out' && x.message.t === 'snapshot'), 'and got it');

  const param = next(connection, (e) => e.t === 'param');
  assert.deepEqual(fake.command('param_set', { name: 'game.penalty_s', value: 6 }), { ok: true });
  assert.deepEqual(await param, { t: 'param', name: 'game.penalty_s', value: 6 });
  assert.deepEqual(fake.command('param_set', { name: 'game.penalty_s', value: 99 }), { ok: false, error: 'out_of_range' });
  assert.deepEqual(fake.command('start'), { ok: false, error: 'wrong_phase' });
  assert.equal(fake.param('game.penalty_s')?.value, 6);
  const replies = traffic.filter((x) => x.direction === 'out' && x.message.t === 'reply');
  assert.deepEqual(replies.map((x) => x.message.ok), [true, false, false]);
  assert.ok(replies.every((x) => x.message.id >= 1_000_000_000), 'ids the page does not use');

  // A command from the page shows up as input.
  assert.deepEqual(await connection.command({ name: 'pause' }), { ok: true });
  assert.ok(traffic.some((x) => x.direction === 'in' && x.message.t === 'cmd' && x.message.name === 'pause'));
  assert.equal(fake.phase, 'paused');
});

test('game commands follow the phase table of M1-5 and the recording plays', { timeout: 5000 }, async (t) => {
  const { connection, fake } = await setup(t);
  await connected(connection);
  assert.deepEqual(await connection.command({ name: 'pause' }), { ok: false, error: 'wrong_phase' });
  assert.deepEqual(await connection.command({ name: 'quake', args: { mag: 5, zone: 4 } }), { ok: false, error: 'wrong_phase' });
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: true });
  assert.equal(fake.phase, 'countdown');
  for (let i = 0; i < 3000 / STATE_MS; i++) fake.step(STATE_MS);
  assert.equal(fake.phase, 'playing');
  assert.deepEqual(await connection.command({ name: 'quake', args: { mag: 11, zone: 4 } }), { ok: false, error: 'bad_args' });
  assert.deepEqual(await connection.command({ name: 'obstacle_add', args: { type: 'puddle', segment: 70, lane: 0, pos: 0.5 } }),
    { ok: false, error: 'unknown_road' });
  assert.deepEqual(await connection.command({ name: 'obstacle_add', args: { type: 'puddle', segment: 7, lane: 1, pos: 0.5 } }), { ok: true });
  assert.deepEqual(await connection.command({ name: 'obstacle_remove', args: { id: 999 } }), { ok: false, error: 'unknown_obstacle' });

  // Two minutes of the recorded game: scores and deliveries come in.
  for (let i = 0; i < 120_000 / STATE_MS; i++) fake.step(STATE_MS);
  const { state, metrics } = fake.snapshot();
  const scores = metrics.filter((m) => m.name.startsWith('score.')).slice(-4).map((m) => m.value);
  assert.ok(scores.some((s) => s > 0), `scores ${scores}`);
  assert.ok(metrics.some((m) => m.name === 'delivery.time_s'));
  assert.ok(state.timeLeftSeconds < 300 - 100);

  assert.deepEqual(await connection.command({ name: 'pause' }), { ok: true });
  const left = fake.snapshot().state.timeLeftSeconds;
  for (let i = 0; i < 10; i++) fake.step(STATE_MS);
  assert.equal(fake.snapshot().state.timeLeftSeconds, left, 'time stops in a pause');
  assert.deepEqual(await connection.command({ name: 'end' }), { ok: true });
  assert.equal(fake.phase, 'ended');
});

test('a network delay set by the admin shows up in the measured ping', { timeout: 5000 }, async (t) => {
  const { connection, fake } = await setup(t, { phase: 'playing' });
  await connected(connection);
  const ping = () => {
    for (let i = 0; i < METRICS_MS / STATE_MS; i++) fake.step(STATE_MS);
    return fake.snapshot().metrics.filter((m) => m.name === 'net.2.ping_ms').at(-1)!.value;
  };
  assert.ok(ping() < 20);
  assert.deepEqual(await connection.command({ name: 'param_set', args: { name: 'net.2.up.delay_ms', value: 150 } }), { ok: true });
  const measured = ping();
  assert.ok(measured >= 156 && measured < 170, `ping ${measured}`);
});

test('after a drop the page gets the changed values again; a second admin replaces the first', { timeout: 5000 }, async (t) => {
  const { connection, fake, url } = await setup(t, { phase: 'playing' });
  await connected(connection);
  assert.deepEqual(await connection.command({ name: 'param_set', args: { name: 'game.penalty_s', value: 7 } }), { ok: true });
  fake.setBoardConnected(false);
  const resynced = next(connection, (e) => e.t === 'snapshot');
  fake.drop();
  const event = await resynced;
  assert.ok(event.t === 'snapshot');
  assert.equal(event.params.find((p) => p.name === 'game.penalty_s')?.value, 7);
  assert.equal(event.board.connected, false);

  const second = new AdminConnection(url);
  t.after(() => second.stop());
  const replaced = next(connection, (e) => e.t === 'connection' && e.status === 'replaced');
  await connected(second);
  await replaced;
  assert.deepEqual(await second.command({ name: 'new_code' }), { ok: true });
});

test('a too big message closes only that link and the fake server keeps running', { timeout: 5000 }, async (t) => {
  const { connection, fake, url } = await setup(t);
  await connected(connection);
  const raw = new WebSocket(url);
  await once(raw, 'open');
  // The new link replaces the page's link (one admin), so take the code from the raw one.
  const closed = once(raw, 'close');
  raw.send(new Uint8Array(20 * 1024));
  const [code] = await closed;
  assert.equal(code, 1009);
  const again = new AdminConnection(url);
  t.after(() => again.stop());
  await connected(again);
  assert.deepEqual(await again.command({ name: 'new_code' }), { ok: true });
  assert.ok(fake.commands.length > 0);
});

test('refused messages get the contract error and log_get answers with the log (#90)', { timeout: 5000 }, async (t) => {
  const { connection, url } = await setup(t);
  await connected(connection);
  const raw = new WebSocket(url);
  t.after(() => raw.close());
  await once(raw, 'open');
  const answers: any[] = [];
  raw.on('message', (data) => answers.push(decode(data as Buffer)));
  const answer = async (bytes: Uint8Array) => {
    const before = answers.length;
    raw.send(bytes);
    while (answers.slice(before).every((a) => a.t === 'state' || a.t === 'metrics' || a.t === 'board')) {
      await new Promise((ok) => setTimeout(ok, 5));
    }
    return answers.slice(before).find((a) => a.t !== 'state' && a.t !== 'metrics' && a.t !== 'board');
  };
  assert.deepEqual(await answer(new Uint8Array([0xc1])), { t: 'error', reason: 'bad_message' });
  assert.deepEqual(await answer(encode([1, 2])), { t: 'error', reason: 'bad_message' });
  assert.deepEqual(await answer(encode({ t: 'hello' })), { t: 'error', reason: 'unknown_type', ref: 'hello' });
  assert.deepEqual(await answer(encode({ t: 'cmd', name: 'start' })), { t: 'error', reason: 'bad_field', ref: 'cmd' });
  const log = await answer(encode({ t: 'log_get' }));
  assert.equal(log.t, 'log');
  assert.ok(log.entries.length > 0 && log.entries.every((e: any) => typeof e.time === 'number' && typeof e.message === 'string'));
  const later = await answer(encode({ t: 'log_get', since: log.entries.at(-1).time }));
  assert.deepEqual(later, { t: 'log', entries: [] });
});

test('the snapshot gives back the accepted commands as change marks (#101)', { timeout: 5000 }, async (t) => {
  const { connection, url } = await setup(t);
  await connected(connection);
  assert.deepEqual(await connection.command({ name: 'param_set', args: { name: 'physics.grip', value: 0.8 } }), { ok: true });
  assert.deepEqual(await connection.command({ name: 'param_set', args: { name: 'physics.grip', value: 7 } }), { ok: false, error: 'out_of_range' });
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: true });
  // A page that loads again gets them in its first snapshot.
  const again = new AdminConnection(url);
  t.after(() => again.stop());
  const snapshot = await next(again, (e) => e.t === 'snapshot', () => again.start()) as unknown as { marks: { time: number; name: string }[] };
  assert.deepEqual(snapshot.marks.map((m) => m.name), ['physics.grip', 'start']);
  assert.ok(snapshot.marks.every((m) => Number.isFinite(m.time)));
  assert.ok(snapshot.marks[0]!.time <= snapshot.marks[1]!.time);
});

test('the recording is the same for the same seed', () => {
  assert.deepEqual(makeRecording(7), makeRecording(7));
  assert.notDeepEqual(makeRecording(7).events, makeRecording(8).events);
  for (const rider of makeRecording().players) {
    for (const [r, c] of rider.loop) assert.ok(r >= 0 && r <= 5 && c >= 0 && c <= 5, `rider ${rider.id} leaves the city`);
  }
});

test('the state has the package queue of each team once the game runs (#155)', { timeout: 5000 }, async (t) => {
  const { connection, fake } = await setup(t);
  await connected(connection);
  assert.equal(fake.snapshot().state.queues, undefined, 'no queues in the lobby');
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: true });
  for (let i = 0; i < 3000 / STATE_MS; i++) fake.step(STATE_MS);
  // The page reads the queues from a state message, so they pass its check of the message.
  const update = await next(connection, (e) => e.t === 'state' && e.state.phase === 'playing', () => fake.step(STATE_MS));
  assert.ok(update.t === 'state');
  assert.deepEqual(update.state.queues?.map((q) => q.team), [0, 1, 2, 3]);
  assert.ok(update.state.queues?.every((q) => q.size === 5 && q.waiting <= 3 && q.delivered === 0 && q.nextInSeconds === 15));

  await connection.command({ name: 'pause' });
  const paused = fake.snapshot().state.queues;
  for (let i = 0; i < 50; i++) fake.step(STATE_MS);
  assert.deepEqual(fake.snapshot().state.queues, paused, 'the queue waits in a pause');
  await connection.command({ name: 'reset' });
  assert.equal(fake.snapshot().state.queues, undefined, 'a new game starts without the old queues');
});

test('the queues agree with the recorded deliveries and show an empty and a full queue', () => {
  const recording = makeRecording();
  const waiting = new Set<number>();
  for (let s = 0; s <= recording.seconds; s++) {
    for (const q of queuesAt(recording, s)) {
      const delivered = recording.events.filter((e) => e.kind === 'delivery' && e.t <= s &&
        recording.players[e.player].team === q.team).length;
      assert.equal(q.delivered, delivered, `team ${q.team} at ${s} s`);
      assert.ok(q.waiting >= 0 && q.waiting <= q.size, `team ${q.team} at ${s} s: ${q.waiting}`);
      assert.ok(q.nextInSeconds > 0 && q.nextInSeconds <= 15);
      assert.ok(q.delivered + q.waiting + q.missed <= q.total);
      waiting.add(q.waiting);
    }
  }
  assert.ok(waiting.has(0) && waiting.has(5), `seen: ${[...waiting]}`);
  assert.ok(queuesAt(recording, recording.seconds).some((q) => q.missed > 0));
});

// The demo riders ride in lanes, heavy traffic slows them, and `obstacle_ahead`
// lands on the road of the chosen courier (#49).

type Point = { x: number; z: number };

async function play(t: TestContext) {
  const { connection, fake } = await setup(t, { phase: 'playing' });
  await connected(connection);
  const steps = (n: number) => { for (let i = 0; i < n; i++) fake.step(STATE_MS); };
  const player = (id: number): Point => fake.snapshot().state.players[id];
  return { connection, fake, steps, player };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const fromLine = (v: number) => v - 100 * Math.round(v / 100);

/** The way a rider goes now, as a unit step along one axis; undefined while it turns. */
function heading(a: Point, b: Point): { dx: number; dz: number } | undefined {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(dx) > 1e-6 && Math.abs(dz) > 1e-6) return undefined;
  return { dx: Math.sign(dx), dz: Math.sign(dz) };
}

test('couriers and cars ride on the right side of the road, in their lanes', { timeout: 5000 }, async (t) => {
  const { fake, steps } = await play(t);
  let checked = 0;
  for (let i = 0; i < 300; i++) {
    const before = fake.snapshot().state;
    steps(1);
    const after = fake.snapshot().state;
    for (const [list, offset] of [['players', 1.75], ['npcCars', 5.25]] as const) {
      for (const [n, now] of after[list].entries()) {
        const way = heading(before[list][n], now);
        if (!way) continue;
        // Right of (dx, dz) is (-dz, dx): x to the east, z to the south.
        const side = way.dx !== 0 ? fromLine(now.z) / way.dx : -fromLine(now.x) / way.dz;
        assert.ok(Math.abs(side - offset) < 1e-6, `${list} ${n}: ${side} m right of the centre line`);
        checked++;
      }
    }
  }
  assert.ok(checked > 1000);
});

/** Metres that courier 0 rides in one second, with or without an obstacle on its road. */
async function ridden(t: TestContext, lane?: 'own' | 'whole' | 'other') {
  const game = await play(t);
  game.steps(20);
  const a = game.player(0);
  game.steps(1);
  const start = game.player(0);
  const way = heading(a, start)!;
  if (lane) {
    // The road under courier 0, from the contracts ID rules.
    const east = way.dx !== 0;
    const row = Math.round((east ? start.z : start.x) / 100);
    const block = Math.floor((east ? start.x : start.z) / 100);
    const segment = east ? 5 * row + block : 30 + 6 * block + row;
    const own = way.dx > 0 || way.dz > 0 ? 1 : 3;
    const number = lane === 'whole' ? 0 : lane === 'own' ? own : 4 - own;
    await game.connection.command({ name: 'param_set', args: { name: 'obstacles.heavy_traffic.effect', value: 1 } });
    await game.connection.command({ name: 'obstacle_add', args: { type: 'heavy_traffic', segment, lane: number, pos: 0.5 } });
  }
  game.steps(10);
  return distance(start, game.player(0));
}

test('heavy traffic slows the courier that rides on that road in that direction', { timeout: 5000 }, async (t) => {
  const free = await ridden(t);
  assert.ok(await ridden(t, 'own') < free / 2);
  assert.ok(await ridden(t, 'whole') < free / 2);
  assert.equal((await ridden(t, 'other')).toFixed(3), free.toFixed(3));
});

test('obstacle_ahead puts the obstacle in front of the chosen courier, in its lane', { timeout: 5000 }, async (t) => {
  for (const id of [0, 3, 6]) {
    const game = await play(t);
    game.steps(57);
    await game.connection.command({ name: 'obstacle_ahead', args: { type: 'puddle', player: id } });
    const obstacle = game.fake.snapshot().state.obstacles.at(-1)!;
    assert.ok(obstacle.lane === 1 || obstacle.lane === 3);
    const at = segmentToWorld(obstacle.segment, obstacle.lane, obstacle.pos);
    let closest = distance(game.player(id), at);
    assert.ok(closest > 10 && closest < 60, `starts ${closest} m away`);
    for (let i = 0; i < 60; i++) {
      game.steps(1);
      closest = Math.min(closest, distance(game.player(id), at));
    }
    assert.ok(closest < 3, `courier ${id} passes it, closest ${closest} m`);
  }
});

async function setup(t: TestContext, options: FakeServerOptions = {}) {
  const server = createServer();
  const fake = attachFakeServer(server, { autoplay: false, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `ws://127.0.0.1:${address.port}/ws/admin`;
  const connection = new AdminConnection(url);
  t.after(() => { connection.stop(); fake.close(); server.close(); });
  return { connection, fake, url };
}

function connected(connection: AdminConnection) {
  return next(connection, (e) => e.t === 'connection' && e.status === 'connected', () => connection.start());
}

function next(connection: AdminConnection, matches: (e: AdminUpdate) => boolean, action?: () => void) {
  return new Promise<AdminUpdate>((resolve) => {
    const unsubscribe = connection.subscribe((event) => {
      if (!matches(event)) return;
      resolve(event);
      queueMicrotask(() => unsubscribe());
    });
    action?.();
  });
}
