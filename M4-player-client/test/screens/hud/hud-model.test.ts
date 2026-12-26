import assert from "node:assert/strict";
import { test } from "node:test";
import { clockState, formatTime, penaltyText, scoreRows, speedKmh, speedSteps, standings, wheelDigits } from "../../../src/screens/hud/hud-model.ts";

test("formatTime shows minutes and two digits of seconds", () => {
  for (const [seconds, text] of [
    [0, "0:00"],
    [5, "0:05"],
    [59, "0:59"],
    [60, "1:00"],
    [61, "1:01"],
    [300, "5:00"],
    [299, "4:59"],
  ] as const) {
    assert.equal(formatTime(seconds), text, String(seconds));
  }
});

test("formatTime cuts a fraction down", () => {
  assert.equal(formatTime(59.9), "0:59");
  assert.equal(formatTime(0.99), "0:00");
  assert.equal(formatTime(120.5), "2:00");
});

test("formatTime shows 0:00 for a negative, missing or endless value", () => {
  for (const value of [-1, -0.5, Number.NaN, Infinity, -Infinity, undefined as unknown as number]) {
    assert.equal(formatTime(value), "0:00", String(value));
  }
});

test("scoreRows gives the four teams in the order of the lobby", () => {
  const rows = scoreRows([10, 25, 5, 0], null);
  assert.deepEqual(
    rows.map((r) => [r.team, r.name, r.score]),
    [
      [0, "Alelade", 10],
      [1, "Über Eats", 25],
      [2, "Götür", 5],
      [3, "Zigros Yemek", 0],
    ],
  );
});

test("scoreRows does not sort by points", () => {
  assert.deepEqual(scoreRows([1, 9, 3, 5], null).map((r) => r.team), [0, 1, 2, 3]);
});

test("scoreRows marks only the team of this phone", () => {
  assert.deepEqual(scoreRows([1, 2, 3, 4], 2).map((r) => r.mine), [false, false, true, false]);
  assert.equal(scoreRows([1, 2, 3, 4], null).some((r) => r.mine), false);
});

test("scoreRows gives every row the colour of its team", () => {
  assert.deepEqual(scoreRows([0, 0, 0, 0], null).map((r) => r.color), ["#2f6fdb", "#2e9e55", "#8a4fd0", "#e0b020"]);
});

test("scoreRows reads a short list, a negative or a wrong score as 0 and cuts a decimal", () => {
  assert.deepEqual(scoreRows([4], null).map((r) => r.score), [4, 0, 0, 0]);
  assert.deepEqual(scoreRows([], null).map((r) => r.score), [0, 0, 0, 0]);
  assert.deepEqual(scoreRows([-3, Number.NaN, Infinity, 7.9], null).map((r) => r.score), [0, 0, 0, 7]);
});

test("penaltyText gives nothing when the player does not wait", () => {
  for (const value of [0, -1, Number.NaN, Infinity, undefined as unknown as number]) {
    assert.equal(penaltyText(value), null, String(value));
  }
});

test("penaltyText rounds the seconds up", () => {
  assert.equal(penaltyText(3), "Düştün. 3 sn bekle");
  assert.equal(penaltyText(2.01), "Düştün. 3 sn bekle");
  assert.equal(penaltyText(0.2), "Düştün. 1 sn bekle");
  assert.equal(penaltyText(1), "Düştün. 1 sn bekle");
});

test("speed meter: m/s to km/h, rounded; nothing made up for a missing or wrong value", () => {
  assert.equal(speedKmh(10), 36);
  assert.equal(speedKmh(15), 54);
  assert.equal(speedKmh(60), 216);
  assert.equal(speedKmh(0.1), 0);
  assert.equal(speedKmh(undefined), 0);
  assert.equal(speedKmh(-3), 0);
  assert.equal(speedKmh(Number.NaN), 0);
  assert.equal(speedKmh(Number.POSITIVE_INFINITY), 0);
});

test("the clock is calm, then the last minute, then the last 15 seconds", () => {
  assert.deepEqual([300, 61, 60, 16, 15, 0, Number.NaN].map(clockState), ["calm", "calm", "soon", "soon", "last", "last", "last"]);
});

test("standings: the same points share a place and keep their order in the row", () => {
  const rows = scoreRows([10, 30, 30, 0], null);
  assert.deepEqual(standings(rows, [0, 1, 2, 3]).map((s) => s.rank), [3, 1, 1, 4]);
  assert.deepEqual(standings(rows, [0, 1, 2, 3]).map((s) => s.slot), [2, 0, 1, 3]);
  assert.deepEqual(standings(rows, [2, 1, 0, 3]).map((s) => s.slot), [2, 1, 0, 3]);
});

test("wheelDigits fills the wheels from the right and never shows more than fits", () => {
  assert.deepEqual(wheelDigits(0, 5), [null, null, null, null, 0]);
  assert.deepEqual(wheelDigits(1370, 5), [null, 1, 3, 7, 0]);
  assert.deepEqual(wheelDigits(123456, 5), [9, 9, 9, 9, 9]);
  assert.deepEqual(wheelDigits(Number.NaN, 3), [null, null, 0]);
});

test("the dial of the speed ends at the top speed in force", () => {
  assert.equal(speedSteps(35, 35, 7), 7);
  assert.equal(speedSteps(35, 60, 7), 4); // the same speed is only half of a higher limit
  assert.equal(speedSteps(60, 60, 7), 7);
  assert.equal(speedSteps(5, 5, 7), 7);
  assert.equal(speedSteps(30, 60, 7), 4);
  assert.equal(speedSteps(80, 60, 7), 7); // just after the limit was lowered
  assert.equal(speedSteps(0, 60, 7), 0);
  assert.equal(speedSteps(35, undefined, 7), 7);
  assert.equal(speedSteps(Number.NaN, 60, 7), 0);
});
