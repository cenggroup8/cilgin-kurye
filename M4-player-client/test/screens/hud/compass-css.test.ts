// The look of the compass and of the drive buttons lives in CSS, which a node test cannot draw.
// These tests read the style sheets and keep the rules that a phone needs (Safari and touch size).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const screens = readFileSync(new URL("../../../src/screens/screens.css", import.meta.url), "utf8");
const game = readFileSync(new URL("../../../src/game.css", import.meta.url), "utf8");

/** The text of every rule whose selector is exactly `selector`. */
function rules(css: string, selector: string): string[] {
  const found: string[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1]!.split(",").some((s) => s.trim() === selector)) found.push(m[2]!);
  }
  return found;
}

test("clip-path is only on the leaf layers of the arrow, never on an element with preserve-3d", () => {
  for (const parent of [".hud-compass", ".hud-compass-stage", ".hud-compass-tilt", ".hud-compass-arrow"]) {
    for (const body of rules(screens, parent)) assert.doesNotMatch(body, /clip-path/, parent);
  }
  const layer = rules(screens, ".hud-compass-layer").join("\n");
  assert.match(layer, /-webkit-clip-path:/);
  assert.match(layer, /\bclip-path:/);
  assert.doesNotMatch(layer, /preserve-3d/);
  assert.match(rules(screens, ".hud-compass-tilt").join("\n"), /preserve-3d/);
  assert.match(rules(screens, ".hud-compass-arrow").join("\n"), /preserve-3d/);
});

test("the arrow has three layers at three heights and uses no image", () => {
  for (const layer of ["base", "mid", "top"]) {
    assert.equal(rules(screens, `.hud-compass-layer[data-layer="${layer}"]`).length, 1, layer);
  }
  assert.doesNotMatch(screens, /url\(/);
});

test("the compass sits in the top middle, away from the corner buttons", () => {
  const body = rules(screens, ".hud-compass").join("\n");
  assert.match(body, /left: 50%/);
  assert.match(body, /translateX\(-50%\)/);
  assert.doesNotMatch(body, /\bright:/);
});

test("the drive buttons are full of colour and at least 44 px", () => {
  const body = rules(game, ".drive-controls button").join("\n");
  assert.match(body, /background: #[0-9a-f]{6};/i, "a full colour, not see-through");
  for (const size of ["width", "height"]) {
    const min = new RegExp(`${size}: clamp\\(([\\d.]+)rem`).exec(body);
    assert.ok(min, size);
    assert.ok(Number(min[1]) * 16 >= 44, `${size} at least 44 px`);
  }
  assert.equal(rules(game, '.drive-controls button[data-control="throttle"]').length, 1);
});

test("the strip of digits moves by tenths of its own height (Safari rounds the height of a line)", () => {
  const hud = readFileSync(new URL("../../../src/screens/hud/hud.css", import.meta.url), "utf8");
  assert.match(rules(hud, ".hud-wheel-strip").join("\n"), /translateY\(calc\(var\(--digit, 0\) \* -10%\)\)/);
});
