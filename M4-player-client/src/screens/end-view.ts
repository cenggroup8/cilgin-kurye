// The end screen: the courier of the winner with the headline below it, set like the logo, and a
// table with the points of the four teams, like the high scores of an arcade machine.
//
// The rows come one after the other, from the last team to the first, while their points roll;
// then the winner rides in and the headline lands. All of that is CSS (end.css) and plays once,
// when the screen opens. The parts are made once and written again only when a value changes, so
// the 30 states a second do not start it again.

import { el, setAttribute, setText } from "./dom.ts";
import { endResult } from "./end-model.ts";
import { createCounter } from "./hud/counter-view.ts";
import type { TeamId, TeamScores, Winners } from "./placeholder-types.ts";
import { TEXT } from "./texts.ts";

export interface EndView {
  /** Call it on every new state while the game is over. `myTeam` marks the own team. */
  update(scores: TeamScores, winners: Winners, myTeam: TeamId | null): void;
  destroy(): void;
}

export function createEndView(root: HTMLElement, onReplay?: () => void): EndView {
  const doc = root.ownerDocument;
  const screen = el(doc, "section", { class: "end-screen" });
  const win = el(doc, "div", { class: "end-win" });
  // One courier for each team; only the winners are shown (more than one after a draw).
  const riders = el(doc, "div", { class: "end-riders", "aria-hidden": "true" });
  const rider = [0, 1, 2, 3].map((team) => el(doc, "span", { class: "end-rider", "data-team": String(team), "data-hidden": "true" }));
  riders.append(...rider);
  const headline = el(doc, "h1", { class: "result-title" });
  win.append(riders, headline);

  const result = el(doc, "div", { class: "end-result" });
  const own = el(doc, "p", { class: "end-own" });
  const table = el(doc, "div", { class: "end-table" });
  const rows = [0, 1, 2, 3].map((place) => {
    const node = el(doc, "div", { class: "end-row", role: "img", "data-place": String(place) });
    const rank = el(doc, "span", { class: "end-rank" });
    const name = el(doc, "span", { class: "end-name" });
    const counter = createCounter(doc);
    node.append(rank, name, counter.node);
    table.append(node);
    return { node, name, counter, rank };
  });
  result.append(own, table);
  screen.append(win, result);
  if (onReplay) {
    const replay = el(doc, "button", { type: "button", class: "end-replay" }, TEXT.end.replay);
    replay.addEventListener("click", onReplay);
    result.append(replay);
  }
  root.append(screen);

  function show(scores: TeamScores, winners: Winners, myTeam: TeamId | null): void {
    const end = endResult(scores, winners, myTeam);
    // After a draw the couriers and the golden rows show who won; the names are for a screen reader.
    const words = end.kind === "draw" ? TEXT.end.drawShort : end.headline;
    setText(headline, words);
    setAttribute(headline, "aria-label", end.headline);
    setAttribute(headline, "data-text", words); // the dark shape behind the letters
    setAttribute(headline, "data-result", end.kind);
    setText(own, end.own);
    setAttribute(screen, "data-winner", end.kind === "win" ? String(end.winners[0]) : end.kind);
    setAttribute(riders, "data-count", String(end.winners.length));
    rider.forEach((node, team) => setAttribute(node, "data-hidden", end.winners.includes(team as TeamId) ? "false" : "true"));
    end.rows.forEach((data, index) => {
      const { node, name, counter, rank } = rows[index]!;
      setText(name, data.name);
      setText(rank, String(data.rank));
      counter.show(data.score);
      setAttribute(node, "aria-label", data.label);
      setAttribute(node, "style", `--team-color:${data.color}`);
      setAttribute(node, "data-team", String(data.team));
      setAttribute(node, "data-winner", data.winner ? "true" : "false");
      setAttribute(node, "data-mine", data.mine ? "true" : "false");
    });
  }
  show([], [], null);

  return {
    update: show,
    destroy() {
      screen.remove();
    },
  };
}
