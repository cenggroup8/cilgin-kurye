// The page that lost the player to another page of the same phone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createMovedView } from "../../src/screens/moved-view.ts";
import { fakeRoot } from "./fake-dom.ts";

function setup() {
  const root = fakeRoot();
  const calls: string[] = [];
  const view = createMovedView(root as unknown as HTMLElement, {
    onContinue: () => calls.push("continue"),
    onOther: () => calls.push("other"),
  });
  const [button, other] = root.findAll((n) => n.tag === "button");
  return { root, view, calls, button: button!, other: other! };
}

test("moved: one press takes the player back, the second button goes to the join screen", () => {
  const s = setup();
  assert.equal(s.button.textContent, "Buradan devam et");
  s.button.dispatch("click");
  s.other.dispatch("click");
  assert.deepEqual(s.calls, ["continue", "other"]);
});

test("moved: a second press while we wait sends nothing", () => {
  const s = setup();
  s.view.setBusy(true);
  assert.equal(s.button.disabled, true);
  assert.equal(s.button.textContent, "Bağlanıyor…");
  s.button.dispatch("click");
  assert.deepEqual(s.calls, []);
  s.view.setBusy(false);
  assert.equal(s.button.textContent, "Buradan devam et");
});

test("moved: destroy takes the screen away", () => {
  const s = setup();
  s.view.destroy();
  assert.equal(s.root.children.length, 0);
});
