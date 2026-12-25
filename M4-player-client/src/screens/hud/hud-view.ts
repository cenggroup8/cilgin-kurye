// The top of the game screen: time, the points of the four teams, the penalty
// countdown, a short message (toast) and the "connection lost" band.
//
// The look comes from the street of the game. The points are number plates like the one on the
// scooter: the colour band is the team, the own plate is bigger, and the leader has a
// chequered edge. The time is the countdown of a traffic light, made of lamps like the
// LED board; the box next to it is the box on the scooter, empty or with a package.
//
// The view only shows what `update` gives it. The elements are made once and
// their texts are written again on every update, so a screen reader does not
// read a text again when it did not change. A part is shown or hidden with the
// `data-hidden` attribute ("true" or "false"); screens.css does the rest, like
// the other views do with `data-winner` and `data-mine`.

import { el } from "../dom.ts";
import type { ConnectionState, HudFrame } from "../placeholder-types.ts";
import { TEXT } from "../texts.ts";
import { clockLight, digitDots, formatTime, leaders, penaltyText, scoreRows, speedKmh } from "./hud-model.ts";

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

function setHidden(node: HTMLElement, hidden: boolean): void {
  node.setAttribute("data-hidden", hidden ? "true" : "false");
}

/** Writes only a change, so the page is not laid out again 60 times a second. */
function setAttribute(node: HTMLElement, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

/** The lamps of the clock: up to two digits for the minutes, a colon and two digits for the seconds. */
function createLamps(doc: Document): { node: HTMLElement; show(text: string): void } {
  const node = el(doc, "span", { class: "hud-lamps", "aria-hidden": "true" });
  const digits = [0, 1, 2, 3].map(() => {
    const digit = el(doc, "span", { class: "hud-digit" });
    const dots = digitDots("").map(() => el(doc, "span", { class: "hud-dot" }));
    digit.append(...dots);
    return { digit, dots };
  });
  const colon = el(doc, "span", { class: "hud-colon" });
  colon.append(el(doc, "span", { class: "hud-dot", "data-on": "true" }), el(doc, "span", { class: "hud-dot", "data-on": "true" }));
  node.append(digits[0]!.digit, digits[1]!.digit, colon, digits[2]!.digit, digits[3]!.digit);
  let shown = "";
  return {
    node,
    show(text) {
      if (text === shown) return;
      shown = text;
      const [minutes = "", seconds = ""] = text.split(":");
      const values = `${minutes.slice(-2).padStart(2, " ")}${seconds}`;
      digits.forEach(({ digit, dots }, place) => {
        const value = values[place] ?? " ";
        setHidden(digit, value === " ");
        digitDots(value).forEach((on, k) => setAttribute(dots[k]!, "data-on", on ? "true" : "false"));
      });
    },
  };
}

export function createHudView(root: HTMLElement): HudView {
  const doc = root.ownerDocument;
  const hud = el(doc, "section", { class: "hud" });
  const bar = el(doc, "div", { class: "hud-bar" });
  const clock = el(doc, "div", { class: "hud-clock" });
  // The place for the package, always there; the box in it is shown while the player carries one.
  const box = el(doc, "span", { class: "hud-box" });
  const packageIcon = el(doc, "span", { class: "hud-package", role: "img", "aria-label": TEXT.hud.packageIcon, "data-hidden": "true" });
  box.append(packageIcon);
  // The time as a text is only for a screen reader; the eye reads the lamps.
  const time = el(doc, "span", { class: "hud-time", role: "timer", "aria-label": TEXT.hud.timeLabel });
  const lamps = createLamps(doc);
  clock.append(box, time, lamps.node);

  const sides = [0, 1].map(() => el(doc, "div", { class: "hud-scores" }));
  const plates = scoreRows(EMPTY_FRAME.scores, null).map((_, index) => {
    const plate = el(doc, "span", { class: "hud-score", role: "img" });
    const name = el(doc, "span", { class: "hud-score-name" });
    const points = el(doc, "span", { class: "hud-score-points" });
    plate.append(name, points);
    sides[index < 2 ? 0 : 1]!.append(plate);
    return { plate, name, points, score: 0, beat: 0 };
  });
  bar.append(sides[0]!, clock, sides[1]!);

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
    const clockText = formatTime(frame.remainingSeconds);
    setText(time, clockText);
    lamps.show(clockText);
    setAttribute(clock, "data-light", clockLight(frame.remainingSeconds));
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

    const rows = scoreRows(frame.scores, frame.myTeam);
    const ahead = leaders(rows);
    rows.forEach((row, index) => {
      const item = plates[index]!;
      setText(item.name, row.name);
      setText(item.points, String(row.score));
      setAttribute(item.plate, "aria-label", `${row.name} ${row.score}${row.mine ? `, ${TEXT.end.yours}` : ""}`);
      setAttribute(item.plate, "style", `--team-color:${row.color}`);
      setAttribute(item.plate, "data-team", String(row.team));
      setAttribute(item.plate, "data-mine", row.mine ? "true" : "false");
      setAttribute(item.plate, "data-leader", ahead.has(row.team) ? "true" : "false");
      // New points shake the plate. Two names of the same animation, in turns, start it again each time.
      if (row.score > item.score) item.beat = item.beat === 1 ? 2 : 1;
      else if (row.score < item.score) item.beat = 0;
      item.score = row.score;
      setAttribute(item.plate, "data-beat", String(item.beat));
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
