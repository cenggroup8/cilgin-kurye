import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyLine, ParamHistory } from '../../src/params/paramHistory.ts';

test('the history keeps each new value once', () => {
  const h = new ParamHistory();
  for (const [time, value] of [[0, 8], [10, 8], [20, 5], [30, 5], [40, 8]] as const) h.record('a', value, time);
  assert.deepEqual(h.of('a'), [{ time: 0, value: 8 }, { time: 20, value: 5 }, { time: 40, value: 8 }]);
  assert.deepEqual(h.of('b'), []);
});

test('a smaller value is a step down, at the time of the change', () => {
  const line = historyLine([{ time: 0, value: 8 }, { time: 100_000, value: 5 }], null, 140_000);
  // 50 s are shown: the change is 40 s back, at a fifth of the width.
  assert.equal(line.span, 50_000);
  assert.equal(line.path, 'M0 8H46.4V84H232');
  assert.equal(line.next, '');
});

test('a chosen value that is not sent is a step after now, also before the first change', () => {
  const line = historyLine([{ time: 0, value: 8 }], 2, 5000);
  assert.equal(line.path, 'M0 8H184');
  assert.equal(line.next, 'M184 8V84H232');
  assert.ok(!/NaN|Infinity/.test(JSON.stringify(historyLine([{ time: 0, value: 8 }], 8, 0))));
});
