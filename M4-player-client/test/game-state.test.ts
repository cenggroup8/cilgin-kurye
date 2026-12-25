import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readGameState } from '../src/game-state.ts';

test('the arrow to the target is off unless the server says that the admin turned it on', () => {
  const compass = (extra: Record<string, unknown>) => readGameState({ phase: 'playing', players: [], ...extra }, 0, 0)?.compass;
  assert.equal(compass({}), false);
  assert.equal(compass({ compass: false }), false);
  assert.equal(compass({ compass: 1 }), false);
  assert.equal(compass({ compass: true }), true);
});
