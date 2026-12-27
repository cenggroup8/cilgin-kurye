import assert from "node:assert/strict";
import { test } from "node:test";
import { whenVisible, type VisiblePage } from "../src/page-visible.ts";

function page(hidden: boolean) {
  const target = new EventTarget();
  const doc = Object.assign(target, { hidden });
  return { doc: doc as unknown as VisiblePage, show(on: boolean) { doc.hidden = !on; target.dispatchEvent(new Event("visibilitychange")); } };
}

test("a page on the screen says hello at once", () => {
  let runs = 0;
  whenVisible(page(false).doc, () => runs++);
  assert.equal(runs, 1);
});

test("a page opened in the background waits until the player looks at it, and runs once", () => {
  const p = page(true);
  let runs = 0;
  whenVisible(p.doc, () => runs++);
  p.show(false);
  assert.equal(runs, 0);
  p.show(true);
  assert.equal(runs, 1);
  p.show(false);
  p.show(true);
  assert.equal(runs, 1);
});
