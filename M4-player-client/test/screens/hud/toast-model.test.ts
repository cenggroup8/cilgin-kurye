import assert from "node:assert/strict";
import { test } from "node:test";
import { createFrameToaster, createToastModel, frameToast, packageToast, scoreGain, scoreToast, type ToastFrame } from "../../../src/screens/hud/toast-model.ts";

/** A clock that only moves when the test says so. */
function fakeClock(start = 1000) {
  return {
    time: start,
    now() {
      return this.time;
    },
  };
}

test("a pushed message is shown right away", () => {
  const toast = createToastModel(fakeClock(), { durationMs: 2000 });
  assert.equal(toast.pull(), null);
  toast.push("+10");
  assert.equal(toast.pull(), "+10");
  assert.equal(toast.pull(), "+10");
});

test("a message goes when its time is over, not before", () => {
  const clock = fakeClock();
  const toast = createToastModel(clock, { durationMs: 2000 });
  toast.push("+10");
  clock.time += 1999;
  assert.equal(toast.pull(), "+10");
  clock.time += 1;
  assert.equal(toast.pull(), null);
});

test("messages come in the order they were added, each for its own time", () => {
  const clock = fakeClock();
  const toast = createToastModel(clock, { durationMs: 1000 });
  toast.push("A");
  toast.push("B");
  toast.push("C");
  const seen: Array<string | null> = [];
  for (let i = 0; i < 4; i++) {
    seen.push(toast.pull());
    clock.time += 1000;
  }
  assert.deepEqual(seen, ["A", "B", "C", null]);
});

test("the time of the next message starts when it comes to the front", () => {
  const clock = fakeClock();
  const toast = createToastModel(clock, { durationMs: 1000 });
  toast.push("A");
  toast.push("B");
  clock.time += 1000;
  assert.equal(toast.pull(), "B");
  clock.time += 999;
  assert.equal(toast.pull(), "B");
  clock.time += 1;
  assert.equal(toast.pull(), null);
});

test("the same message twice in a row is added once", () => {
  const clock = fakeClock();
  const toast = createToastModel(clock, { durationMs: 1000 });
  toast.push("+5");
  toast.push("+5");
  toast.push("+5");
  clock.time += 1000;
  assert.equal(toast.pull(), null);
});

test("the same message after another one is added again", () => {
  const clock = fakeClock();
  const toast = createToastModel(clock, { durationMs: 1000 });
  toast.push("+5");
  toast.push("+10");
  toast.push("+5");
  const seen: Array<string | null> = [];
  for (let i = 0; i < 4; i++) {
    seen.push(toast.pull());
    clock.time += 1000;
  }
  assert.deepEqual(seen, ["+5", "+10", "+5", null]);
});

test("the same message is shown again after the first one is gone", () => {
  const clock = fakeClock();
  const toast = createToastModel(clock, { durationMs: 1000 });
  toast.push("+5");
  clock.time += 1000;
  assert.equal(toast.pull(), null);
  toast.push("+5");
  assert.equal(toast.pull(), "+5");
});

test("tick moves on without a pull", () => {
  const clock = fakeClock();
  const toast = createToastModel(clock, { durationMs: 1000 });
  toast.push("A");
  toast.push("B");
  clock.time += 1000;
  toast.tick();
  clock.time += 500;
  assert.equal(toast.pull(), "B");
});

test("a bad duration is refused", () => {
  for (const durationMs of [0, -1, Number.NaN, Infinity]) {
    assert.throws(() => createToastModel(fakeClock(), { durationMs }), RangeError, String(durationMs));
  }
});

test("scoreToast gives +N when the points of the own team went up", () => {
  assert.equal(scoreToast([0, 0, 0, 0], [10, 0, 0, 0], 0), "+10");
  assert.equal(scoreToast([10, 5, 0, 0], [10, 12, 0, 0], 1), "+7");
});

test("scoreToast gives nothing when the score went down or stayed the same", () => {
  assert.equal(scoreToast([10, 0, 0, 0], [5, 0, 0, 0], 0), null);
  assert.equal(scoreToast([10, 0, 0, 0], [10, 0, 0, 0], 0), null);
});

test("scoreToast gives nothing on the first frame", () => {
  assert.equal(scoreToast(null, [10, 0, 0, 0], 0), null);
  assert.equal(scoreToast(undefined, [10, 0, 0, 0], 0), null);
});

test("scoreToast gives nothing for the points of another team or without a team", () => {
  assert.equal(scoreToast([0, 0, 0, 0], [0, 9, 0, 0], 0), null);
  assert.equal(scoreToast([0, 0, 0, 0], [9, 0, 0, 0], null), null);
});

test("scoreToast ignores wrong numbers and cuts a decimal", () => {
  assert.equal(scoreToast([0, 0, 0, 0], [Number.NaN, 0, 0, 0], 0), null);
  assert.equal(scoreToast([Number.NaN, 0, 0, 0], [4, 0, 0, 0], 0), "+4");
  assert.equal(scoreToast([0, 0, 0, 0], [2.9, 0, 0, 0], 0), "+2");
  assert.equal(scoreToast([], [3, 0, 0, 0], 0), "+3");
});

test("scoreGain is the points of the own team, and 0 for everything else", () => {
  assert.equal(scoreGain([0, 0, 0, 0], [10, 0, 0, 0], 0), 10);
  assert.equal(scoreGain([10, 5, 0, 0], [10, 12, 0, 0], 1), 7);
  assert.equal(scoreGain([0, 0, 0, 0], [10, 0, 0, 0], 1), 0); // the points of another team
  assert.equal(scoreGain([0, 0, 0, 0], [10, 0, 0, 0], null), 0);
  assert.equal(scoreGain(null, [10, 0, 0, 0], 0), 0);
  assert.equal(scoreGain([10, 0, 0, 0], [4, 0, 0, 0], 0), 0);
});

test("packageToast: a pickup is false -> true", () => {
  assert.equal(packageToast(false, true), "Paket alındı");
  assert.equal(packageToast(false, true, 10), "Paket alındı"); // points do not change a pickup
});

test("packageToast: a delivery is true -> false, with the points of the same frame in one message", () => {
  assert.equal(packageToast(true, false), "Teslim edildi");
  assert.equal(packageToast(true, false, 0), "Teslim edildi");
  assert.equal(packageToast(true, false, 10), "Teslim edildi +10");
  assert.equal(packageToast(true, false, 7), "Teslim edildi +7");
});

test("packageToast: no change and the first frame give nothing", () => {
  assert.equal(packageToast(true, true), null);
  assert.equal(packageToast(false, false, 10), null);
  assert.equal(packageToast(undefined, true), null);
  assert.equal(packageToast(null, false, 10), null);
});

const frame = (over: Partial<ToastFrame> = {}): ToastFrame => ({
  phase: "playing", hasPackage: false, scores: [0, 0, 0, 0], myTeam: 0, ...over,
});

test("frameToast: a pickup while playing", () => {
  assert.equal(frameToast(frame(), frame({ hasPackage: true })), "Paket alındı");
});

test("frameToast: a delivery with the points of the own team is one message", () => {
  const before = frame({ hasPackage: true });
  assert.equal(frameToast(before, frame({ hasPackage: false, scores: [10, 0, 0, 0] })), "Teslim edildi +10");
  assert.equal(frameToast(before, frame({ hasPackage: false })), "Teslim edildi");
});

test("frameToast: the points of the own team without a delivery of this player are +N", () => {
  assert.equal(frameToast(frame(), frame({ scores: [10, 0, 0, 0] })), "+10");
  assert.equal(frameToast(frame({ hasPackage: true }), frame({ hasPackage: true, scores: [10, 0, 0, 0] })), "+10");
});

test("frameToast: a delivery that gives points to another team has no points in the message", () => {
  assert.equal(frameToast(frame({ hasPackage: true }), frame({ scores: [0, 10, 0, 0] })), "Teslim edildi");
});

test("frameToast: no pickup or delivery message in a pause, at the end, or on the first frame", () => {
  assert.equal(frameToast(frame({ phase: "paused" }), frame({ phase: "paused", hasPackage: true })), null);
  assert.equal(frameToast(frame({ phase: "countdown" }), frame({ hasPackage: true })), null);
  assert.equal(frameToast(frame({ hasPackage: true }), frame({ phase: "ended" })), null);
  assert.equal(frameToast(null, frame({ hasPackage: true })), null);
  assert.equal(frameToast(undefined, frame({ hasPackage: true, scores: [10, 0, 0, 0] })), null);
});

test("frameToast: nothing changed, nothing to say", () => {
  assert.equal(frameToast(frame({ hasPackage: true }), frame({ hasPackage: true })), null);
});

test("the toaster pushes the message of each frame, and forgets the last frame on reset", () => {
  const pushed: string[] = [];
  const toaster = createFrameToaster({ push: (m) => void pushed.push(m) });
  toaster.update(frame()); // the first frame
  toaster.update(frame({ hasPackage: true }));
  toaster.update(frame({ hasPackage: true })); // nothing changed
  toaster.update(frame({ hasPackage: false, scores: [10, 0, 0, 0] }));
  assert.deepEqual(pushed, ["Paket alındı", "Teslim edildi +10"]);
  toaster.reset();
  toaster.update(frame({ hasPackage: true, scores: [10, 0, 0, 0] })); // first frame again: no message
  toaster.update(frame({ hasPackage: false, scores: [20, 0, 0, 0] }));
  assert.deepEqual(pushed, ["Paket alındı", "Teslim edildi +10", "Teslim edildi +10"]);
});
