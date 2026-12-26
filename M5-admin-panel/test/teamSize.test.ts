import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tooBig } from '../src/ui/teamSize.ts';

test('the note says what has to happen before a game for 4', () => {
  assert.equal(tooBig([0, 1, 2, 3, 0], 1), '5 oyuncu var. 4 kişilik oyun için 1 kişi çıkmalı.');
  assert.equal(tooBig([0, 2, 2], 1), 'Götür takımında 1 kişiden fazlası var. Biri boş bir takıma geçmeli.');
  assert.equal(tooBig([0, 1, 2, 3], 1), null);
});
