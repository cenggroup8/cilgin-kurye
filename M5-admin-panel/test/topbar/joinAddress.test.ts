import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JoinAddress, shortAddress } from '../../src/topbar/joinAddress.ts';

test('a new address of the server is told once, and a server that is away changes nothing', async () => {
  let host = '192.168.1.20';
  let away = false;
  const asked: string[] = [];
  const told: string[] = [];
  const address = new JoinAddress((url) => told.push(url), async (url) => {
    asked.push(url);
    if (away) throw new Error('offline');
    return { ok: true, json: async () => ({ url: `http://${host}:8080/?code=123456` }) };
  });
  address.watch('123456');
  await address.check();
  await address.check();
  assert.deepEqual(told, ['http://192.168.1.20:8080/?code=123456']);
  assert.equal(asked[0], '/join.json?code=123456');

  away = true;
  await address.check();
  away = false;
  host = '10.0.0.7';
  await address.check();
  assert.deepEqual(told.slice(1), ['http://10.0.0.7:8080/?code=123456']);

  address.stop();
  const before = asked.length;
  await address.check();
  assert.equal(asked.length, before);
});

test('an answer without an address is ignored, also from a server that does not know the question', async () => {
  const told: string[] = [];
  for (const answer of [{ ok: false, json: async () => ({}) }, { ok: true, json: async () => ({ url: 5 }) }]) {
    const address = new JoinAddress((url) => told.push(url), async () => answer);
    address.watch('123456');
    await address.check();
    address.stop();
  }
  assert.deepEqual(told, []);
});

test('the address on the page has no game code', () => {
  assert.equal(shortAddress('http://192.168.1.20:8080/?code=123456'), '192.168.1.20:8080');
  assert.equal(shortAddress('nothing'), '');
});
