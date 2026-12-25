// The top of the game screen: time, the points of the four teams, the penalty
// countdown, a short message (toast) and the "connection lost" band.
//
// The view only shows what `update` gives it. The elements are made once and
// their texts are written again on every update, so a screen reader does not
// read a text again when it did not change. A part is shown or hidden with the
// `data-hidden` attribute ("true" or "false"); screens.css does the rest, like
// the other views do with `data-winner` and `data-mine`.

import { el } from "../dom.ts";
import type { ConnectionState, HudFrame } from "../placeholder-types.ts";
import { TEXT } from "../texts.ts";
import { formatTime, penaltyText, scoreRows, speedKmh } from "./hud-model.ts";

export interface HudViewState {
  frame: HudFrame;
  /** The message to show now (from the toast model), or null. */
  toast: string | null;
  connection: ConnectionState;
  /** Own speed in m/s, shown as a speed meter at the top left. Without it the meter is not drawn. */
  speed?: number;
}

export interface HudView {
  /** Call it on every new state. */
  update(state: HudViewState): void;
  destroy(): void;
}

const EMPTY_FRAME: HudFrame = {
  remainingSeconds: 0,
  scores: [0, 0, 0, 0],
  myTeam: null,
  hasPackage: false,
  penaltySeconds: 0,
  findMeCooldownTicks: 0,
};

/** The thin bar of the speed meter is full at this speed (km/h). */
const SPEED_FULL_KMH = 100;

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Writes an attribute only when it changes: `update` runs in every frame, and Safari styles the element again on every write. */
function setAttr(node: HTMLElement, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

function setHidden(node: HTMLElement, hidden: boolean): void {
  setAttr(node, "data-hidden", hidden ? "true" : "false");
}

export function createHudView(root: HTMLElement): HudView {
  const doc = root.ownerDocument;
  const hud = el(doc, "section", { class: "hud" });
  const bar = el(doc, "div", { class: "hud-bar" });
  const left = el(doc, "div", { class: "hud-left" });
  const time = el(doc, "span", { class: "hud-time", role: "timer", "aria-label": TEXT.hud.timeLabel });
  // A small box drawn with CSS, shown while the player carries a package.
  const packageIcon = el(doc, "span", { class: "hud-package", role: "img", "aria-label": TEXT.hud.packageIcon, "data-hidden": "true" });
  left.append(time, packageIcon);
  const scores = el(doc, "div", { class: "hud-scores" });
  const scoreItems = scoreRows(EMPTY_FRAME.scores, null).map(() => {
    const item = el(doc, "span", { class: "hud-score" });
    scores.append(item);
    return item;
  });
  bar.append(left, scores);

  const penalty = el(doc, "div", { class: "hud-penalty", role: "status" });
  const toast = el(doc, "div", { class: "hud-toast", role: "status" });
  const connection = el(doc, "div", { class: "hud-connection", role: "alert" }, TEXT.hud.connectionLost);

  // The speed meter, top left below the bar: the number in km/h and a thin bar that fills with the speed.
  const speed = el(doc, "div", { class: "hud-speed", role: "img", "data-hidden": "true" });
  const speedValue = el(doc, "span", { class: "hud-speed-value" }, "0");
  const speedUnit = el(doc, "span", { class: "hud-speed-unit" }, TEXT.hud.speedUnit);
  const speedFill = el(doc, "span", { class: "hud-speed-fill" });
  const speedTrack = el(doc, "span", { class: "hud-speed-track" });
  speedTrack.append(speedFill);
  speed.append(speedValue, speedUnit, speedTrack);

  hud.append(bar, speed, penalty, toast, connection);
  root.append(hud);

  function show(state: HudViewState): void {
    const { frame } = state;
    setText(time, formatTime(frame.remainingSeconds));
    setHidden(packageIcon, !frame.hasPackage);
    setHidden(speed, state.speed === undefined);
    if (state.speed !== undefined) {
      const kmh = speedKmh(state.speed);
      setText(speedValue, String(kmh));
      // Written only when the number changes, so the page is not laid out again 60 times a second.
      const label = `${TEXT.hud.speedLabel} ${kmh} ${TEXT.hud.speedUnit}`;
      if (speed.getAttribute("aria-label") !== label) {
        speed.setAttribute("aria-label", label);
        speedFill.setAttribute("style", `width:${Math.min(100, Math.round((kmh / SPEED_FULL_KMH) * 100))}%`);
      }
    }

    scoreRows(frame.scores, frame.myTeam).forEach((row, index) => {
      const item = scoreItems[index]!;
      setText(item, `${row.name} ${row.score}`);
      setAttr(item, "style", `--team-color:${row.color}`);
      setAttr(item, "data-team", String(row.team));
      setAttr(item, "data-mine", row.mine ? "true" : "false");
    });

    const waiting = penaltyText(frame.penaltySeconds);
    setText(penalty, waiting ?? "");
    setHidden(penalty, waiting === null);

    const message = state.toast ?? "";
    setText(toast, message);
    setHidden(toast, message === "");

    setHidden(connection, state.connection === "connected");
  }
  show({ frame: EMPTY_FRAME, toast: null, connection: "connected" });

  return {
    update: show,
    destroy() {
      hud.remove();
    },
  };
}
