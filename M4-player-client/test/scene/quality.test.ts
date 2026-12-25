import assert from "node:assert/strict";
import { test } from "node:test";
import { FrameRate } from "../../src/scene/frame-rate.ts";
import { AUTO_STEPS, AutoQuality, PHONE_START, QUALITY, qualityChoice } from "../../src/scene/quality.ts";
import { PerfMeter, perfLines } from "../../src/screens/hud/perf-view.ts";
import { QUALITY_LABELS, qualityHint } from "../../src/screens/quality-options.ts";

/** Runs a device that needs `cost(step)` seconds for a frame. Returns the steps it went through. */
function run(auto: AutoQuality, seconds: number, cost: (index: number) => number, limit: number | null = null): number[] {
  const steps: number[] = [AUTO_STEPS.indexOf(auto.step)];
  for (let t = 0; t < seconds; ) {
    const target = Math.min(limit ?? 60, 60);
    const dt = Math.max(1 / target, cost(AUTO_STEPS.indexOf(auto.step)));
    t += dt;
    if (auto.frame(dt, limit)) steps.push(AUTO_STEPS.indexOf(auto.step));
  }
  return steps;
}

test("a phone starts at the middle level and stays there while it keeps up, also when it could do more", () => {
  const auto = new AutoQuality(true);
  assert.equal(auto.step.level, "medium");
  assert.deepEqual(run(auto, 300, () => 1 / 200), [PHONE_START]);
  assert.equal(new AutoQuality(false).step.level, "high");
});

test("a slow phone goes down until the frames come in time, a very slow one ends at the lowest level", () => {
  const slow = new AutoQuality(true);
  const steps = run(slow, 8, (i) => (i < 4 ? 1 / 40 : 1 / 70));
  assert.deepEqual(steps, [PHONE_START, 3, 4]);
  assert.equal(slow.step.level, "low");
  const verySlow = new AutoQuality(true);
  run(verySlow, 30, () => 1 / 35);
  assert.equal(verySlow.step, AUTO_STEPS[AUTO_STEPS.length - 1]);
});

test("the picture does not jump back and forth: a better step that did not hold is tried again later and later", () => {
  const auto = new AutoQuality(true);
  const changes = run(auto, 300, (i) => (i <= PHONE_START ? 1 / 40 : 1 / 100)).length - 1;
  assert.ok(changes >= 3 && changes <= 13, `${changes} changes in 5 minutes`);
});

test("a phone that was slow for a moment comes back to its level", () => {
  const auto = new AutoQuality(true);
  run(auto, 4, () => 1 / 30);
  assert.notEqual(AUTO_STEPS.indexOf(auto.step), PHONE_START);
  run(auto, 120, () => 1 / 200);
  assert.equal(AUTO_STEPS.indexOf(auto.step), PHONE_START);
});

test("a low limit of the admin is not a slow phone, and a hidden page is not one", () => {
  const auto = new AutoQuality(true);
  assert.deepEqual(run(auto, 60, () => 0, 20), [PHONE_START]);
  for (let i = 0; i < 50; i++) assert.equal(auto.frame(1), false);
});

test("a lower level is cheaper in everything", () => {
  const { low, medium, high } = QUALITY;
  assert.ok(low.ratio < medium.ratio && medium.ratio < high.ratio);
  assert.ok(low.view < medium.view && medium.view < high.view);
  assert.deepEqual([low.shadows, medium.shadows, high.shadows], ["none", "still", "live"]);
  assert.ok(low.detail < medium.detail && medium.detail < high.detail);
});

test("no level limits the frames: without a limit of the admin every frame of a 60 or 120 Hz screen is drawn", () => {
  for (const hz of [60, 120]) {
    const rate = new FrameRate();
    let drawn = 0;
    for (let i = 0; i < hz * 5; i++) if (rate.frame((i * 1000) / hz, 1 / hz) !== null) drawn++;
    assert.equal(drawn, hz * 5);
  }
});

test("a limit of 60 on a 60 Hz screen loses no frame when the clock of the browser is not exact", () => {
  const rate = new FrameRate();
  rate.limit = 60;
  let drawn = 0;
  for (let i = 0; i < 600; i++) if (rate.frame((i * 1000) / 60 + ((i * 7) % 5) - 2, 1 / 60) !== null) drawn++;
  assert.ok(drawn >= 598, `${drawn} of 600`);
});

test("the frame meter: frames in a second, the slowest frame, and a phone that holds 30 frames itself", () => {
  const meter = new PerfMeter();
  let out = null;
  for (let i = 0; i <= 31 && !out; i++) out = meter.frame(i === 20 ? (i * 1000) / 60 + 12 : (i * 1000) / 60, 2);
  assert.ok(out && Math.abs(out.fps - 60) <= 1 && out.worst === 29 && out.code === 2, JSON.stringify(out));
  const drawn = { calls: 60, triangles: 21400, width: 844, height: 390, level: "Düşük" };
  assert.match(perfLines(out!, drawn, null).join("|"), /^60 FPS\|en yavaş 29 ms\|kod 2 ms\|21\.400 üçgen\|60 çizim\|844×390 Düşük$/);
  assert.match(perfLines({ fps: 30, worst: 34, best: 33, code: 3 }, drawn, null)[6]!, /Düşük Güç Modu/);
  assert.match(perfLines({ fps: 30, worst: 34, best: 33, code: 3 }, drawn, 30)[6]!, /panel sınırı 30/);
  assert.equal(perfLines({ fps: 30, worst: 60, best: 16, code: 20 }, drawn, null).length, 6);
});

test("the choice in the menu: unknown is automatic, and automatic says the level that is drawn now", () => {
  assert.equal(qualityChoice(null), "auto");
  assert.equal(qualityChoice("ultra"), "auto");
  assert.equal(qualityChoice("low"), "low");
  assert.equal(QUALITY_LABELS.medium, "Orta");
  assert.match(qualityHint("auto", "low"), /Şu an: Düşük/);
  assert.doesNotMatch(qualityHint("high", "high"), /Şu an/);
});
