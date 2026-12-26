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

// A game for 4 with two people and two bots, as M1 sends it: always 8 places, the empty ones at (0, 0).
const place = (index: number, team: number, name: string, isBot: boolean, connected: boolean, x = 0, z = 0) =>
  ({ index, team, name, isBot, connected, pose: { x, z, heading: 0 } });
const gameForFour = [
  place(0, 0, 'Ada', false, true, 18, 18), place(1, 2, 'Deniz', false, true, 18, 482),
  place(2, 1, '', true, false), place(3, 1, '', true, false), place(4, 2, '', true, false), place(5, 2, '', true, false),
  place(6, 3, 'Bot 6', true, true, 482, 482), place(7, 1, 'Bot 7', true, true, 482, 18),
];

test('an empty place of a game for 4 is not drawn next to the blue store', () => {
  const frame = readGameState({ phase: 'playing', players: gameForFour, teamSize: 1 }, 0, 0)!;
  assert.deepEqual(frame.players.map((p) => p.id), [0, 1, 6, 7]);
  assert.deepEqual(frame.teamCounts, [1, 0, 1, 0]);
});

test('a player whose motorcycle a bot took over is still drawn', () => {
  const players = [place(0, 0, 'Ada', false, true, 18, 18), place(1, 2, 'Deniz', true, false, 18, 482)];
  assert.deepEqual(readGameState({ phase: 'playing', players }, 0, 0)!.players.map((p) => p.id), [0, 1]);
});

test('a team that has only empty places cannot win', () => {
  const players = [gameForFour[0], gameForFour[2], gameForFour[4]];
  assert.deepEqual(readGameState({ phase: 'ended', players, scores: [] }, 0, 0)!.winners, [0]);
});
