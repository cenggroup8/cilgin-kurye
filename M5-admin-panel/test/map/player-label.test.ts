import assert from 'node:assert/strict';
import test from 'node:test';
import { playerLabel } from '../../src/map/toolbar.ts';

test('the player list shows the name the player typed', () => {
  assert.equal(playerLabel({ id: 0, name: 'Ayşe' }), 'Ayşe');
  assert.equal(playerLabel({ id: 3, name: '  Mehmet ' }), 'Mehmet');
});

test('without a name it says Oyuncu and the 1-based number, as the other lists do', () => {
  assert.equal(playerLabel({ id: 0 }), 'Oyuncu 1');
  assert.equal(playerLabel({ id: 4, name: '' }), 'Oyuncu 5');
  assert.equal(playerLabel({ id: 2, name: '   ' }), 'Oyuncu 3');
});
