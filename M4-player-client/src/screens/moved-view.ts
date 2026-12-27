// The screen of a page that lost the player to another page of the same phone. One big button takes
// the player back; the name, the code and the team are still known, so there is nothing to type.

import { el } from "./dom.ts";
import { TEXT } from "./texts.ts";

export interface MovedViewOptions {
  /** "Continue here": say hello again with the same player. */
  onContinue: () => void;
  /** To the join screen, for another name or code. */
  onOther: () => void;
}

export interface MovedView {
  /** Disables the button while we wait for the answer of M2. */
  setBusy(busy: boolean): void;
  destroy(): void;
}

export function createMovedView(root: HTMLElement, options: MovedViewOptions): MovedView {
  const doc = root.ownerDocument;
  // The place of the join screen: the same town, picture and button (town.css, join.css).
  const screen = el(doc, "section", { class: "screen join-screen moved-screen" });
  const brand = el(doc, "div", { class: "join-logo", "aria-hidden": "true" });
  const title = el(doc, "h1", {}, TEXT.moved.title);
  const text = el(doc, "p", { class: "moved-text", role: "status" }, TEXT.moved.text);
  const button = el(doc, "button", { type: "button", class: "primary" }, TEXT.moved.button) as HTMLButtonElement;
  const other = el(doc, "button", { type: "button", class: "moved-other" }, TEXT.moved.other);
  screen.append(brand, title, text, button, other);
  root.append(screen);

  let busy = false;
  button.addEventListener("click", () => {
    if (!busy) options.onContinue();
  });
  other.addEventListener("click", options.onOther);

  return {
    setBusy(value) {
      busy = value;
      button.disabled = value;
      button.textContent = value ? TEXT.moved.busy : TEXT.moved.button;
    },
    destroy() {
      screen.remove();
    },
  };
}
