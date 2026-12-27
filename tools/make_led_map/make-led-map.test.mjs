// node --test tools/make_led_map/make-led-map.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildMap, buildUncutMap, renderHeader } from "./make-led-map.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => JSON.parse(readFileSync(root + p, "utf8"));
const plan = read("contracts/city_plan.json");
const layout = () => read("M6-led-board/hardware/strip_layout.json");

test("the strip layout and the city plan give 788 LEDs on 60 roads and 4 stores", () => {
  const map = buildMap(plan, layout());
  assert.equal(map.leds.length, 788);
  assert.deepEqual(map.chainLeds, [398, 390]);
  assert.equal(map.segmentInfo.length, 60);
  assert.equal(map.leds.filter((l) => l.store >= 0).length, 8);
  assert.match(renderHeader(map), /constexpr uint16_t kLedCount = 788;/);
});

test("a broken layout is refused with the reason", () => {
  const missing = layout();
  missing.chains[1].pieces.pop();
  assert.throws(() => buildMap(plan, missing), /segment 35 \(v_0_5\) has no LEDs/);

  const twice = layout();
  twice.chains[0].pieces[1].segment = 1;
  twice.chains[0].pieces[1].name = "h_0_1";
  assert.throws(() => buildMap(plan, twice), /segment 1 has two pieces/);

  const turned = layout();
  turned.chains[0].pieces[1].dir = "b_to_a";
  assert.throws(() => buildMap(plan, turned), /LED order does not follow b_to_a/);

  const gap = layout();
  gap.chains[0].pieces[2].first += 1;
  assert.throws(() => buildMap(plan, gap), /piece starts at/);
});

const calibration = () => read("tools/make_led_map/uncut_board.json");

test("the calibration of the uncut board gives every road its LEDs between two crossings", () => {
  const map = buildUncutMap(plan, calibration());
  assert.deepEqual(map.chainLeds, [526, 526]);
  assert.equal(map.leds.length, 1052);
  assert.equal(map.segmentInfo.length, 60);
  assert.equal(map.leds.filter((l) => l.store >= 0).length, 8);
  for (const [id, s] of map.segmentInfo.entries()) {
    const leds = map.leds.slice(s.first, s.first + s.count);
    assert.ok(leds.every((l) => l.segment === id), `road ${id} has only its own LEDs`);
    const ts = leds.map((l) => l.t);
    assert.ok(ts.every((t, k) => k === 0 || (s.reversed ? t < ts[k - 1] : t > ts[k - 1])), `road ${id} follows its direction`);
  }
  // h_0_0 runs from node n_0_0 (u = 0) to n_0_1 (u = 0.2) on the top row (v = 0).
  const first = map.leds[map.segmentInfo[0].first];
  assert.ok(first.v === 0 && first.u > 0 && first.u < 0.2);
  assert.match(renderHeader(map), /constexpr uint16_t kLedCount = 1052;/);
});

test("a broken calibration is refused with the reason", () => {
  const turned = calibration();
  turned.strips[0].dir = turned.strips[0].dir === "east" ? "west" : "east";
  assert.throws(() => buildUncutMap(plan, turned), /crossings do not follow the data direction/);

  const missing = calibration();
  missing.strips = missing.strips.filter((s) => s.axis !== "v" || s.line !== 5);
  assert.throws(() => buildUncutMap(plan, missing), /no strip for v5/);

  const off = calibration();
  off.strips[1].cross[2] = 9999;
  assert.throws(() => buildUncutMap(plan, off), /a crossing is off the strip/);
});
