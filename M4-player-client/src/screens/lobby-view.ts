// The lobby screen: four team buttons and a waiting text.
//
// The view only shows `teamSlots` and tells `onPickTeam` which team was
// pressed. Whether the pick worked is known only when M2 answers, so the
// button of the chosen team changes with the next `update`, not at the press.

import { el } from "./dom.ts";
import { teamSlots, type TeamSlot } from "./lobby-model.ts";
import type { TeamCounts, TeamId } from "./placeholder-types.ts";
import { TEXT } from "./texts.ts";

export interface LobbyViewOptions {
  onPickTeam: (team: TeamId) => void;
}

export interface LobbyView {
  /** Call it on every new state. `myTeam` is null until the player has picked one; `places`: places in a team. */
  update(counts: TeamCounts, myTeam: TeamId | null, places?: number): void;
  destroy(): void;
}

export function createLobbyView(root: HTMLElement, options: LobbyViewOptions): LobbyView {
  const doc = root.ownerDocument;
  const screen = el(doc, "section", { class: "screen lobby-screen" });
  const title = el(doc, "h1", {}, TEXT.lobby.title);
  const list = el(doc, "div", { class: "team-list" });
  const waiting = el(doc, "p", { class: "waiting" }, TEXT.lobby.waiting);

  let slots: TeamSlot[] = teamSlots([], null);
  const buttons = slots.map((slot) => {
    const button = el(doc, "button", { type: "button", class: "team-button" }) as HTMLButtonElement;
    button.addEventListener("click", () => {
      const current = slots[slot.team];
      if (current && current.selectable) options.onPickTeam(current.team);
    });
    list.append(button);
    return button;
  });

  // The server sends a state about 30 times a second. A button that is rewritten at that rate
  // (new text node, new attributes) can lose the finger's press on a phone: the touch starts on
  // the old text node and ends on a new one, and the click never comes. So only what changed is written.
  const shown = buttons.map(() => ({ label: "", disabled: null as boolean | null, pressed: "", style: "" }));

  function render(): void {
    slots.forEach((slot, index) => {
      const button = buttons[index]!;
      const last = shown[index]!;
      if (last.label !== slot.label) {
        button.textContent = slot.label;
        last.label = slot.label;
      }
      if (last.disabled !== !slot.selectable) {
        button.disabled = !slot.selectable;
        last.disabled = !slot.selectable;
      }
      const pressed = slot.mine ? "true" : "false";
      if (last.pressed !== pressed) {
        button.setAttribute("aria-pressed", pressed);
        last.pressed = pressed;
      }
      const style = `--team-color:${slot.color}`;
      if (last.style !== style) {
        button.setAttribute("style", style);
        last.style = style;
      }
    });
  }

  screen.append(title, list, waiting);
  root.append(screen);
  render();

  return {
    update(counts, myTeam, places) {
      slots = teamSlots(counts, myTeam, places);
      render();
      const text = myTeam === null && slots.every((slot) => slot.full) ? TEXT.lobby.allFull : TEXT.lobby.waiting;
      if (waiting.textContent !== text) waiting.textContent = text;
    },
    destroy() {
      screen.remove();
    },
  };
}
