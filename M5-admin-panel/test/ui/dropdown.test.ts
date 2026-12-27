import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeList, rowForKey, rowForText } from '../../src/ui/dropdown.ts';
import { PLAYER_TONES } from '../../src/ui/format.ts';
import { darkTextOn, markText } from '../../src/ui/playerMark.ts';

test('the arrows, Home and End move in the list and stop at its ends', () => {
  assert.deepEqual(['ArrowDown', 'ArrowUp', 'Home', 'End'].map((k) => rowForKey(k, 1, 4)), [2, 0, 0, 3]);
  assert.equal(rowForKey('ArrowDown', 3, 4), 3);
  assert.equal(rowForKey('ArrowUp', 0, 4), 0);
  assert.equal(rowForKey('ArrowDown', -1, 4), 0, 'nothing chosen: the first row');
  assert.equal(rowForKey('ArrowUp', -1, 4), 3, 'nothing chosen: the last row');
  assert.equal(rowForKey('x', 1, 4), null);
  assert.equal(rowForKey('Home', -1, 0), null, 'an empty list');
});

test('typed letters find a row; one letter again and again goes through its rows', () => {
  const rows = ['Tüm tahta', 'Kuzeybatı', 'Kuzey', 'Doğu', 'İz'];
  assert.equal(rowForText(rows, 'd', 0), 3);
  assert.equal(rowForText(rows, 'k', 0), 1);
  assert.equal(rowForText(rows, 'kk', 1), 2);
  assert.equal(rowForText(rows, 'k', 2), 1, 'round the end');
  assert.equal(rowForText(rows, 'ku', 1), 1, 'more letters stay on a row that fits');
  assert.equal(rowForText(rows, 'i', 0), 4, 'Turkish i');
  assert.equal(rowForText(rows, 'x', 0), null);
});

test('the list opens under the button, above it near the bottom, and stays in the window', () => {
  const view = { width: 800, height: 600 };
  const list = { width: 200, height: 300 };
  assert.deepEqual(placeList({ left: 100, top: 50, bottom: 90, width: 150 }, list, view), { left: 100, top: 96, maxHeight: 496 });
  assert.deepEqual(placeList({ left: 100, top: 500, bottom: 540, width: 150 }, list, view), { left: 100, top: 194, maxHeight: 486 });
  assert.equal(placeList({ left: 750, top: 50, bottom: 90, width: 40 }, list, view).left, 592);
  const long = placeList({ left: 0, top: 200, bottom: 240, width: 40 }, { width: 200, height: 2000 }, view);
  assert.ok(long.top + long.maxHeight <= view.height);
});

test('the mark of a player: the first letter of a person, the number of a bot', () => {
  assert.equal(markText({ id: 0, name: 'Selim', bot: false }), 'S');
  assert.equal(markText({ id: 1, name: ' ismail', bot: false }), 'İ');
  assert.equal(markText({ id: 5, name: 'Bot 5', bot: true }), '5');
  assert.equal(markText({ id: 6, name: 'Bot', bot: true }), '7');
  assert.equal(markText({ id: 2, name: 'Oyuncu 3', bot: false }), '3', 'no name was sent');
});

test('the text in the mark is dark on the light tones and light on the dark ones', () => {
  assert.deepEqual(PLAYER_TONES.map(([light, dark]) => [darkTextOn(light), darkTextOn(dark)]), [[true, false], [true, true], [true, false], [true, true]]);
});
