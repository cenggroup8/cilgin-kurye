import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test, type TestContext } from 'node:test';
import { AdminConnection, type AdminUpdate } from '../../src/comm/connection.ts';
import { attachAdminFixture } from './adminFixture.ts';

test('correlates replies and emits marks only for accepted commands', { timeout: 5000 }, async (t) => {
  const { connection, fixture } = await setup(t);
  const updates: AdminUpdate[] = [];
  connection.subscribe((event) => updates.push(event));
  await next(connection, (e) => e.t === 'connection' && e.status === 'connected', () => connection.start());
  const [start, invalid, change] = await Promise.all([
    connection.command({ name: 'start' }),
    connection.command({ name: 'quake', args: { mag: 11, zone: 4 } }),
    connection.command({ name: 'param_set', args: { name: 'physics.top_speed_mps', value: 22 } }),
  ]);
  assert.deepEqual([start, invalid, change], [{ ok: true }, { ok: false, error: 'bad_args' }, { ok: true }]);
  assert.deepEqual(fixture.commands.map(({ id }) => id), [1, 2, 3]);
  assert.deepEqual(updates.flatMap((e) => e.t === 'mark' ? [e.mark.name] : []), ['start', 'physics.top_speed_mps']);
});

test('reloads the full snapshot after a drop and stops retrying if replaced', { timeout: 5000 }, async (t) => {
  const { connection, fixture, url } = await setup(t);
  await next(connection, (e) => e.t === 'snapshot', () => connection.start());
  assert.deepEqual(await connection.command({ name: 'param_set', args: { name: 'physics.top_speed_mps', value: 25 } }),
    { ok: true });
  fixture.snapshot.params[0].value = 26;
  fixture.snapshot.state.gameCode = '654321';
  fixture.snapshot.metrics.push({ name: 'traffic.car_count', time: Date.now(), value: 2 });
  fixture.snapshot.board.connected = false;
  const reconnecting = next(connection, (e) => e.t === 'connection' && e.status === 'reconnecting');
  const resynced = next(connection, (e) => e.t === 'snapshot');
  fixture.drop();
  await reconnecting;
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: false, error: 'not_connected' });
  const event = await resynced;
  assert.ok(event.t === 'snapshot');
  assert.equal(event.params[0].value, 26);
  assert.equal(event.state.gameCode, '654321');
  assert.equal(event.metrics.at(-1)?.value, 2);
  assert.equal(event.board.connected, false);
  assert.equal(event.marks?.at(-1)?.name, 'physics.top_speed_mps');

  const second = new AdminConnection(url);
  t.after(() => second.stop());
  const replaced = next(connection, (e) => e.t === 'connection' && e.status === 'replaced');
  await next(second, (e) => e.t === 'connection' && e.status === 'connected', () => second.start());
  await replaced;
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: false, error: 'not_connected' });
  assert.deepEqual(await second.command({ name: 'start' }), { ok: true });
});

test('resyncs after the first game state even if another subscriber throws', { timeout: 2500 }, async (t) => {
  const { connection, fixture } = await setup(t, true);
  const consoleError = t.mock.method(console, 'error', () => {});
  connection.subscribe((e) => {
    if (e.t === 'snapshot') throw new Error('map renderer failed');
  });
  const snapshot = next(connection, (e) => e.t === 'snapshot');
  await next(connection, (e) => e.t === 'connection' && e.status === 'connected', () => connection.start());
  assert.equal((await snapshot).t, 'snapshot');
  assert.equal(consoleError.mock.callCount(), 1);
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: true });

  const entry = { time: Date.now(), message: 'Maç başladı' };
  const log = next(connection, (e) => e.t === 'event', () => fixture.sendUpdate({ t: 'log', entries: [entry] }));
  assert.deepEqual(await log, { t: 'event', entry });
  const error = { t: 'error' as const, reason: 'too_many', ref: 'log_get' };
  const event = await next(connection, (e) => e.t === 'event', () => fixture.sendUpdate(error));
  assert.ok(event.t === 'event');
  assert.equal(event.entry.message, 'log_get · too_many');
});

test('returns a finished match to the lobby and can start again', { timeout: 2500 }, async (t) => {
  const { connection, fixture } = await setup(t);
  await next(connection, (e) => e.t === 'connection' && e.status === 'connected', () => connection.start());
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: true });
  assert.deepEqual(await connection.command({ name: 'param_set', args: { name: 'physics.top_speed_mps', value: 20 } }),
    { ok: true });
  assert.deepEqual(await connection.command({ name: 'end' }), { ok: true });
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: false, error: 'wrong_phase' });

  const state = next(connection, (e) => e.t === 'state' && e.state.phase === 'lobby');
  assert.deepEqual(await connection.command({ name: 'reset' }), { ok: true });
  const lobby = await state;
  assert.ok(lobby.t === 'state');
  assert.equal(lobby.state.timeLeftSeconds, 120);
  assert.equal(fixture.snapshot.params[0].value, 20);
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: true });
});

test('a wrong PIN locks the page without retries, the right one opens it', { timeout: 5000 }, async (t) => {
  const { connection, fixture } = await setup(t, false, 'K7PM42XR');
  const updates: AdminUpdate[] = [];
  connection.subscribe((event) => updates.push(event));
  const locked = () => next(connection, (e) => e.t === 'connection' && e.status === 'locked');
  connection.start();
  await locked();
  connection.start(); // locked: nothing happens before a new PIN
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: false, error: 'not_connected' });
  connection.unlock('AAAAAAAA');
  await locked();
  assert.deepEqual(updates.flatMap((e) => e.t === 'connection' ? [e.status] : []), ['connecting', 'locked', 'connecting', 'locked']);

  await next(connection, (e) => e.t === 'connection' && e.status === 'connected', () => connection.unlock('K7PM42XR'));
  assert.deepEqual(await connection.command({ name: 'start' }), { ok: true });
  // The page sends the PIN again by itself after a drop.
  await next(connection, (e) => e.t === 'connection' && e.status === 'reconnecting', () => fixture.drop());
  await next(connection, (e) => e.t === 'snapshot');
  assert.equal(updates.some((e) => e.t === 'event'), false);
});

async function setup(t: TestContext, waitForFirstState = false, pin?: string) {
  const server = createServer();
  const fixture = attachAdminFixture(server, waitForFirstState, pin);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `ws://127.0.0.1:${address.port}/ws/admin`;
  const connection = new AdminConnection(url);
  t.after(() => { connection.stop(); fixture.close(); server.close(); });
  return { connection, fixture, url };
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
