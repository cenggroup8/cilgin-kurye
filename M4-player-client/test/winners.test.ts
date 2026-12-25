// Who won, when the state of the server says it and when it does not (game-state.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readGameState } from '../src/game-state.ts';

const ended = (scores: number[], teams: number[], over: Record<string, unknown> = {}) => readGameState({
  phase: 'ended', remainingSeconds: 0,
  scores: scores.map((score, team) => ({ team, score })),
  players: teams.map((team, index) => ({ index, team })),
  ...over,
}, 0, null)!.winners;

test('without winners in the state, the playing team with the most points wins', () => {
  assert.deepEqual(ended([0, 0, 147, 172], [0, 1, 2, 3]), [3]);
});

test('the same points are a draw, and a team without players cannot win', () => {
  assert.deepEqual(ended([50, 20, 50, 0], [0, 1, 2, 3]), [0, 2]);
  assert.deepEqual(ended([0, 0, 0, 0], [0, 1]), [0, 1]);
  assert.deepEqual(ended([0, 0, 0, 0], []), []);
});

test('the winners of the server count, and nobody has won while the game runs', () => {
  assert.deepEqual(ended([10, 20, 0, 0], [0, 1], { winners: [0] }), [0]);
  assert.deepEqual(ended([10, 20, 0, 0], [0, 1], { phase: 'playing' }), []);
});
