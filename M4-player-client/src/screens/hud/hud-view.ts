// The top of the game screen: time, the points of the four teams, the penalty
// countdown, a short message (toast) and the "connection lost" band.
//
// The four teams stand in the order of their points, the first one at the left. When a team
// goes past another one, the two change places; new points roll into the number and a "+180"
// drops out of the team. The own team is bigger and says so. The styles are in hud.css.
//
// The view only shows what `update` gives it. The elements are made once and
// their texts are written again on every update, so a screen reader does not
// read a text again when it did not change. A part is shown or hidden with the
// `data-hidden` attribute ("true" or "false"); screens.css does the rest, like
// the other views do with `data-winner` and `data-mine`.

import { el } from "../dom.ts";
import type { ConnectionState, HudFrame } from "../placeholder-types.ts";
import { TEXT } from "../texts.ts";
import { clockState, formatTime, penaltyText, scoreRows, speedKmh, standings, wheelDigits } from "./hud-model.ts";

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
  packageWaitSeconds: null,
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

const WHEELS = 5;

/** A number whose digits roll like the counter of a petrol pump. Only CSS moves them. */
function createCounter(doc: Document): { node: HTMLElement; show(value: number): void } {
  const node = el(doc, "span", { class: "hud-counter", "aria-hidden": "true" });
  const wheels = Array.from({ length: WHEELS }, () => {
    const wheel = el(doc, "span", { class: "hud-wheel" });
    const strip = el(doc, "span", { class: "hud-wheel-strip" }, "0\n1\n2\n3\n4\n5\n6\n7\n8\n9");
    wheel.append(strip);
    node.append(wheel);
    return { wheel, strip };
  });
  return {
    node,
    show(value) {
      setAttr(node, "data-long", value >= 10 ** (WHEELS - 1) ? "true" : "false");
      wheelDigits(value, WHEELS).forEach((digit, place) => {
        const { wheel, strip } = wheels[place]!;
        setAttr(wheel, "data-used", digit === null ? "false" : "true");
        setAttr(strip, "style", `--digit:${digit ?? 0}`);
      });
    },
  };
}

/** The time in big digits; every digit has the same width, so the clock does not shake. */
function createClockFace(doc: Document): { node: HTMLElement; show(text: string): void } {
  const node = el(doc, "span", { class: "hud-clock-face", "aria-hidden": "true" });
  const digits = [0, 1, 2, 3].map(() => el(doc, "span", { class: "hud-clock-digit" }));
  node.append(digits[0]!, digits[1]!, el(doc, "span", { class: "hud-clock-colon" }), digits[2]!, digits[3]!);
  return {
    node,
    show(text) {
      const [minutes = "", seconds = ""] = text.split(":");
      const values = `${minutes.slice(-2).padStart(2, " ")}${seconds}`;
      digits.forEach((digit, place) => {
        const value = (values[place] ?? " ").trim();
        setText(digit, value);
        setHidden(digit, value === "");
      });
    },
  };
}

export function createHudView(root: HTMLElement): HudView {
  const doc = root.ownerDocument;
  const hud = el(doc, "section", { class: "hud" });
  const bar = el(doc, "div", { class: "hud-bar" });
  const clock = el(doc, "div", { class: "hud-clock" });
  // The time as a text is only for a screen reader; the face is what the eye reads.
  const time = el(doc, "span", { class: "hud-time", role: "timer", "aria-label": TEXT.hud.timeLabel });
  const face = createClockFace(doc);
  // What the courier carries, in words: "Paket sende" or "Paket yok".
  const load = el(doc, "span", { class: "hud-load" });
  const loadText = el(doc, "span", { class: "hud-load-text" });
  load.append(el(doc, "span", { class: "hud-load-icon", "aria-hidden": "true" }), loadText);
  clock.append(time, face.node, load);
  bar.append(clock);

  const teams = scoreRows(EMPTY_FRAME.scores, null).map((_, index) => {
    const node = el(doc, "div", { class: "hud-score", role: "img" });
    const body = el(doc, "span", { class: "hud-score-body" });
    const rank = el(doc, "span", { class: "hud-score-rank" });
    const name = el(doc, "span", { class: "hud-score-name" });
    const counter = createCounter(doc);
    const gain = el(doc, "span", { class: "hud-score-gain" });
    body.append(rank, name, counter.node);
    node.append(body, el(doc, "span", { class: "hud-score-crown" }), el(doc, "span", { class: "hud-score-you" }, TEXT.hud.yourTeam), gain);
    bar.append(node);
    return { node, rank, name, counter, gain, score: 0, beat: 0, slot: index };
  });
  // Told once, big, when the game begins: which team this player is in.
  const intro = el(doc, "div", { class: "hud-intro", "data-hidden": "true" });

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

  hud.append(bar, speed, intro, penalty, toast, connection);
  root.append(hud);

  /** False until the first state came: the points of a running game are not new points. */
  let known = false;

  function show(state: HudViewState): void {
    const { frame } = state;
    const clockText = formatTime(frame.remainingSeconds);
    setText(time, clockText);
    face.show(clockText);
    setAttr(clock, "data-state", clockState(frame.remainingSeconds));
    setAttr(load, "data-full", frame.hasPackage ? "true" : "false");
    setText(loadText, frame.hasPackage ? TEXT.hud.packageYes : TEXT.hud.packageNo);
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
    const places = standings(rows, teams.map((team) => team.slot));
    const started = rows.some((row) => row.score > 0);
    rows.forEach((row, index) => {
      const team = teams[index]!;
      const { rank, slot } = places[index]!;
      setText(team.name, row.name);
      setText(team.rank, started ? String(rank) : "");
      setHidden(team.rank, !started);
      team.counter.show(row.score);
      const label = [`${row.name} ${row.score}`, ...(started ? [TEXT.hud.rank(rank)] : []), ...(row.mine ? [TEXT.hud.yourTeam] : [])];
      setAttr(team.node, "aria-label", label.join(", "));
      setAttr(team.node, "style", `--team-color:${row.color}`);
      setAttr(team.node, "data-team", String(row.team));
      setAttr(team.node, "data-mine", row.mine ? "true" : "false");
      setAttr(team.node, "data-slot", String(slot));
      setAttr(team.node, "data-leader", started && rank === 1 ? "true" : "false");
      team.slot = slot;
      // Two names of the same animation, in turns, start it again for every delivery.
      if (known && row.score > team.score) {
        team.beat = team.beat === 1 ? 2 : 1;
        setText(team.gain, `+${row.score - team.score}`);
        // The team that got the points passes in front of the others.
        for (const other of teams) setAttr(other.node, "data-front", other === team ? "true" : "false");
      } else if (row.score < team.score) {
        team.beat = 0;
      }
      team.score = row.score;
      setAttr(team.node, "data-beat", String(team.beat));
      if (row.mine) setText(intro, TEXT.hud.teamIntro(row.name));
    });
    setHidden(intro, frame.myTeam === null);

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
    update(state) {
      show(state);
      known = true;
    },
    destroy() {
      hud.remove();
    },
  };
}
