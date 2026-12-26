// The lobby screen: four team buttons and a waiting text.
//
// Every team is a card: the courier in the team colour with the logo on the box, and below it the button. The button has
// the whole text for a screen reader ("Götür · 1/2"); what is seen on it (name, one helmet for each
// place, "Dolu") lies above it, takes no touches and is hidden from the screen reader.
//
// The view only shows `teamSlots` and tells `onPickTeam` which team was
// pressed. Whether the pick worked is known only when M2 answers, so the
// button of the chosen team changes with the next `update`, not at the press.

import { el, setAttribute, setText } from "./dom.ts";
import { teamSlots, type TeamSlot } from "./lobby-model.ts";
import { MAX_PLAYERS_PER_TEAM, type TeamCounts, type TeamId } from "./placeholder-types.ts";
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
  const screen = el(doc, "section", { class: "screen lobby-screen", "data-picking": "true" });
  // The own team is named by its wide logo.
  const title = el(doc, "h1");
  const titleTeam = el(doc, "span", { class: "team-wide" });
  const titleText = el(doc, "span", {}, TEXT.lobby.title);
  title.append(titleTeam, titleText);
  const list = el(doc, "div", { class: "team-list" });
  const waiting = el(doc, "p", { class: "waiting" }, TEXT.lobby.pick);

  let slots: TeamSlot[] = teamSlots([], null);
  const faces: Array<{ card: HTMLElement; seats: HTMLElement[]; tag: HTMLElement }> = [];
  let places = MAX_PLAYERS_PER_TEAM;
  const buttons = slots.map((slot) => {
    const button = el(doc, "button", { type: "button", class: "team-button" }) as HTMLButtonElement;
    button.addEventListener("click", () => {
      const current = slots[slot.team];
      if (current && current.selectable) options.onPickTeam(current.team);
    });
    const card = el(doc, "div", { class: "team-card", "data-team": String(slot.team) });
    const face = el(doc, "div", { class: "team-face", "aria-hidden": "true" });
    const seats = [0, 1].map(() => el(doc, "i", { class: "team-seat" }));
    const row = el(doc, "span", { class: "team-seats" });
    row.append(...seats);
    const tag = el(doc, "span", { class: "team-tag" });
    const courier = el(doc, "span", { class: "team-courier" });
    courier.append(el(doc, "span", { class: "team-logo", "data-team": String(slot.team) }));
    const name = el(doc, "span", { class: "team-name" });
    name.append(el(doc, "span", { class: "team-wide", "data-team": String(slot.team) }, slot.name));
    face.append(courier, name, row, tag);
    card.append(button, face);
    list.append(card);
    faces.push({ card, seats, tag });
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
      const { card, seats, tag } = faces[index]!;
      setAttribute(card, "data-state", slot.mine ? "mine" : slot.full ? "full" : "open");
      seats.forEach((seat, n) => setAttribute(seat, "data-seat", n >= places ? "none" : n < slot.count ? "taken" : "free"));
      setText(tag, slot.mine ? TEXT.lobby.yours : slot.full ? TEXT.lobby.full : "");
    });
  }

  screen.append(title, list, waiting);
  root.append(screen);
  render();

  return {
    update(counts, myTeam, newPlaces) {
      places = newPlaces ?? MAX_PLAYERS_PER_TEAM;
      slots = teamSlots(counts, myTeam, places);
      render();
      // The title says what to do; after the pick it says what the player got.
      const mine = slots.find((slot) => slot.mine);
      const allFull = !mine && slots.every((slot) => slot.full);
      setAttribute(screen, "data-picking", mine || allFull ? "false" : "true");
      setText(titleTeam, mine ? mine.name : "");
      setAttribute(titleTeam, "data-team", mine ? String(mine.team) : "");
      setAttribute(title, "data-team", mine ? String(mine.team) : ""); // the whole sign takes the colour of the team
      setText(titleText, mine ? ` ${TEXT.lobby.inTeam}` : TEXT.lobby.title);
      setText(waiting, mine ? TEXT.lobby.waiting : allFull ? TEXT.lobby.allFull : TEXT.lobby.pick);
    },
    destroy() {
      screen.remove();
    },
  };
}
