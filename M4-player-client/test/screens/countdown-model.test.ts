import assert from "node:assert/strict";
import { test } from "node:test";
import { countdownNumber, countdownText } from "../../src/screens/countdown-model.ts";

test("each number stays 48 ticks: 180..133 show 3, 132..85 show 2, 84..37 show 1, then Go", () => {
  for (const [ticks, number] of [
    [180, 3],
    [133, 3],
    [132, 2],
    [85, 2],
    [84, 1],
    [37, 1],
    [36, 0],
    [1, 0],
  ] as const) {
    assert.equal(countdownNumber(ticks), number, `${ticks} ticks`);
  }
});

test("no tick left shows Go, also for a negative value", () => {
  assert.equal(countdownNumber(0), 0);
  assert.equal(countdownNumber(-4), 0);
  assert.equal(countdownText(0), "Başla!");
});

test("a longer countdown starts with 3", () => {
  assert.equal(countdownNumber(500), 3);
  assert.equal(countdownText(500), "3");
});

test("a missing or wrong value is not known, and is not shown as a number or as Go", () => {
  for (const value of [undefined, Number.NaN, Infinity, -Infinity]) {
    assert.equal(countdownNumber(value), null, String(value));
    assert.equal(countdownText(value), "…", String(value));
  }
});

test("the text is the number", () => {
  assert.deepEqual([180, 132, 84].map(countdownText), ["3", "2", "1"]);
});
