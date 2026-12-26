import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pingBars, pingLevel } from '../../src/ui/dashboard.ts';
import { eventTone } from '../../src/ui/format.ts';
import { AdminStore, couriers } from '../../src/ui/store.ts';

test('ping bars: percent of a scale of at least 150 ms, no ping no bar', () => {
  assert.deepEqual(pingBars([75, 150, undefined, 0]), [50, 100, 0, 0]);
  assert.deepEqual(pingBars([300, 150]), [100, 50], 'a slow phone moves the scale up');
  assert.deepEqual(pingBars([.1]), [1], 'a measured phone always shows a bar');
});

test('ping colour: changes only when the ping is clearly past a limit', () => {
  assert.deepEqual([20, 100, 200].map((p) => pingLevel(p)), ['good', 'warn', 'bad']);
  assert.equal(pingLevel(64, 'good'), 'good');
  assert.equal(pingLevel(56, 'warn'), 'warn');
  assert.equal(pingLevel(70, 'good'), 'warn');
  assert.equal(pingLevel(50, 'warn'), 'good');
  assert.equal(pingLevel(155, 'warn'), 'warn');
  assert.equal(pingLevel(300, 'good'), 'bad');
});

test('event colours come from the wording of the message', () => {
  assert.equal(eventTone('Deprem (yönetici): büyüklük 5, bölge 4'), 'critical');
  assert.equal(eventTone('Tahta bağlantısı koptu'), 'critical');
  assert.equal(eventTone('Maçı duraklat · wrong_phase'), 'warn');
  assert.equal(eventTone('Maçı başlat · timeout'), 'warn');
  assert.equal(eventTone('Maçı başlat · Kabul edildi'), 'success');
  assert.equal(eventTone('Parametreler başlangıç değerlerine döndü'), 'success');
  assert.equal(eventTone('Oyun başladı'), 'special');
  assert.equal(eventTone('Kayıtlı oyun yüklendi'), 'info');
});

test('couriers: nothing before the first state, then counts from the state', () => {
  const store = new AdminStore((run) => run());
  assert.equal(couriers(store), undefined);
  store.apply({ t: 'state', state: {
    phase: 'playing', timeLeftSeconds: 60, gameCode: '1',
    players: [{ id: 0, team: 0, x: 0, z: 0, fallen: true }, { id: 1, team: 1, x: 0, z: 0, fallen: false }],
    npcCars: [], deliveryPoints: [{ id: 0, x: 0, z: 0 }],
    obstacles: [{ id: 1, type: 'puddle', segment: 1, lane: 0, pos: .5 }, { id: 2, type: 'puddle', segment: 2, lane: 0, pos: .5 }],
  } });
  const c = couriers(store)!;
  assert.deepEqual([c.total, c.riding, c.fallen, c.points], [2, 1, 1, 1]);
  assert.deepEqual([...c.obstacles], [['puddle', 2]]);
});
