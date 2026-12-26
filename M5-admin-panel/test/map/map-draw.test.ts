import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AdminState } from '../../src/comm/protocol.ts';
import { segmentToWorld } from '../../src/map/city.ts';
import { dragPreview, onStretch, MAX_DRAW_LENGTH_M, MIN_DRAG_M, posOnSegment, spanOf } from '../../src/map/hit-test.ts';
import { mapError, nearestPlayer, roadName } from '../../src/map/map-model.ts';
import { hintFor } from '../../src/map/toolbar.ts';

test('a drag along a road gives the middle and the length of the stretch', () => {
  // from 20 m to 60 m of a 100 m road: the middle is at 0.4 and it is 40 m long
  assert.deepEqual(spanOf(0.2, 0.6), { pos: 0.4, length: 40 });
  // the other way round is the same stretch
  assert.deepEqual(spanOf(0.6, 0.2), { pos: 0.4, length: 40 });
});

test('a press without a drag is a click: the usual size, the pos is where it was pressed', () => {
  assert.deepEqual(spanOf(0.5, 0.5), { pos: 0.5 });
  assert.deepEqual(spanOf(0.5, 0.5 + (MIN_DRAG_M - 0.5) / 100), { pos: 0.5 });
  assert.equal(spanOf(0.5, 0.5 + (MIN_DRAG_M + 0.5) / 100).length, MIN_DRAG_M + 0.5);
});

test('a stretch longer than the limit is cut at the limit, on the side of the mouse', () => {
  const s = spanOf(0, 1); // 100 m dragged
  assert.equal(s.length, MAX_DRAW_LENGTH_M);
  assert.ok(Math.abs(s.pos - MAX_DRAW_LENGTH_M / 200) < 1e-9); // 45 m from the start
  const back = spanOf(1, 0);
  assert.equal(back.length, MAX_DRAW_LENGTH_M);
  assert.ok(Math.abs(back.pos - (1 - MAX_DRAW_LENGTH_M / 200)) < 1e-9);
});

test('the position on a road comes from the projection of the mouse on it, clamped to the road', () => {
  // segment 0 runs east from x = 0 (node 0) to x = 100 at z = 0
  assert.equal(posOnSegment(0, 25, 40), 0.25); // the sideways distance does not matter
  assert.equal(posOnSegment(0, -30, 0), 0);
  assert.equal(posOnSegment(0, 400, 0), 1);
  assert.equal(posOnSegment(9999, 10, 10), 0); // no such road
  // a north-south road: segment 30 runs south from node 0
  assert.equal(posOnSegment(30, 0, 70), 0.7);
});

const state = (players: Array<{ id: number; x: number; z: number }>): AdminState => ({
  phase: 'playing', timeLeftSeconds: 100, gameCode: '123456', npcCars: [], obstacles: [], deliveryPoints: [],
  players: players.map((p) => ({ ...p, team: 0, name: `P${p.id}`, fallen: false })),
});

test('a click picks the nearest player within 12 m, only among players in the game', () => {
  const s = state([{ id: 0, x: 100, z: 100 }, { id: 1, x: 108, z: 100 }, { id: 2, x: 0, z: 0 }]);
  const inGame = new Map([[0, 'A'], [1, 'B']]); // place 2 is empty: it sits at 0, 0 and is not a player
  assert.equal(nearestPlayer(s.players, inGame, 105, 100), 1);
  assert.equal(nearestPlayer(s.players, inGame, 99, 101), 0);
  assert.equal(nearestPlayer(s.players, inGame, 1, 1), null, 'the empty place is not picked');
  assert.equal(nearestPlayer(s.players, inGame, 150, 150), null);
  assert.equal(nearestPlayer([], inGame, 100, 100), null);
});

test('the errors of an obstacle command are told in words', () => {
  assert.match(mapError('unknown_player'), /yolda değil/);
  assert.match(mapError('unknown_road'), /yol bulunamadı/);
  assert.match(mapError('wrong_phase'), /oyun sürerken/);
  assert.match(mapError('bad_length'), /90 m/);
  assert.equal(mapError('timeout'), 'Sunucu cevap vermedi');
});

test('every tool says what to do', () => {
  assert.match(hintFor({ kind: 'brush', obstacle: 'puddle' }), /sürükleyerek/);
  assert.doesNotMatch(hintFor({ kind: 'brush', obstacle: 'heavy_traffic' }), /sürükle/);
  assert.match(hintFor({ kind: 'obstacle_ahead', obstacle: 'puddle' }), /oyuncunun üzerine/i);
  assert.equal(hintFor({ kind: 'none' }), '');
});

test('the lens stays on the pressed lane and follows the capped end in both directions', () => {
  for (const segment of [0, 30]) {
    for (const lane of [1, 4]) {
      for (const [from, to, end] of [[0.05, 1, 0.95], [0.95, 0, 0.05], [0.5, 0.48, 0.5], [0.6, 0.2, 0.2]]) {
        const preview = dragPreview({ segment, lane, from, to });
        const expected = segmentToWorld(segment, lane, end);
        assert.ok(Math.abs(preview.point.x - expected.x) < 1e-8);
        assert.ok(Math.abs(preview.point.z - expected.z) < 1e-8);
        assert.equal(preview.length, spanOf(from, to).length);
        assert.ok(Math.abs((from + preview.end) / 2 - preview.pos) < 1e-8);
      }
    }
  }
});

test('the eraser finds a long obstacle anywhere on it, only on its own lane and road', () => {
  const long = { segment: 12, lane: 1, pos: 0.5, length: 40 };
  assert.ok(onStretch({ segment: 12, lane: 1, pos: 0.32 }, long));
  assert.ok(onStretch({ segment: 12, lane: 0, pos: 0.68 }, long));
  assert.ok(onStretch({ segment: 12, lane: 4, pos: 0.5 }, { ...long, lane: 0 }));
  assert.ok(!onStretch({ segment: 12, lane: 2, pos: 0.5 }, long));
  assert.ok(!onStretch({ segment: 13, lane: 1, pos: 0.5 }, long));
  assert.ok(!onStretch({ segment: 12, lane: 1, pos: 0.75 }, long));
  assert.ok(!onStretch({ segment: 12, lane: 1, pos: 0.5 }, { segment: 12, lane: 1, pos: 0.5 }));
});

test('the name of a road says the lane and the way it drives', () => {
  assert.equal(roadName(13, 0), 'Yol 13 · Tüm yol');
  assert.equal(roadName(13, 2), 'Yol 13 · Şerit 2, doğuya');
  assert.equal(roadName(13, 3), 'Yol 13 · Şerit 3, batıya');
  assert.equal(roadName(45, 1), 'Yol 45 · Şerit 1, güneye');
  assert.equal(roadName(45, 4), 'Yol 45 · Şerit 4, kuzeye');
});

test('a double click without a drag takes the whole road, with a drag a stretch over all lanes', () => {
  const whole = dragPreview({ segment: 13, lane: 0, from: 0.2, to: 0.2 });
  assert.deepEqual([whole.start.toFixed(2), whole.end.toFixed(2), whole.pos, whole.length], ['0.05', '0.95', 0.5, MAX_DRAW_LENGTH_M]);
  const part = dragPreview({ segment: 13, lane: 0, from: 0.2, to: 0.5 });
  assert.deepEqual([part.start, part.pos, part.length], [0.2, 0.35, 30]);
  assert.equal(dragPreview({ segment: 13, lane: 2, from: 0.2, to: 0.2 }).length, undefined);
});
