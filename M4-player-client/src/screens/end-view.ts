// The end screen: who won, and the four teams on a podium.
//
// The columns grow one after the other, from the last team to the first, while their points
// roll; then the headline comes and the page takes the colour of the winner. All of that is
// CSS (end.css) and plays once, when the screen opens. The parts are made once and written
// again only when a value changes, so the 30 states a second do not start it again.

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
  const text = el(doc, "div", { class: "end-text" });
  const headline = el(doc, "h1", { class: "result-title" });
  const own = el(doc, "p", { class: "end-own" });
  text.append(headline, own);

  const podium = el(doc, "div", { class: "podium" });
  const rows = [0, 1, 2, 3].map((place) => {
    const node = el(doc, "div", { class: "podium-team", role: "img", "data-place": String(place) });
    const space = el(doc, "span", { class: "podium-space" });
    const column = el(doc, "span", { class: "podium-column" });
    const name = el(doc, "span", { class: "podium-name" });
    const counter = createCounter(doc);
    column.append(el(doc, "span", { class: "podium-crown" }), name, counter.node);
    space.append(column);
    const foot = el(doc, "span", { class: "podium-foot" });
    const rank = el(doc, "span", { class: "podium-rank" });
    foot.append(rank, el(doc, "span", { class: "podium-you" }, TEXT.hud.yourTeam));
    node.append(space, foot);
    podium.append(node);
    return { node, name, counter, rank };
  });

  screen.append(text, podium);
  if (onReplay) {
    const replay = el(doc, "button", { type: "button", class: "end-replay" }, TEXT.end.replay);
    replay.addEventListener("click", onReplay);
    text.append(replay);
  }
  root.append(screen);

  function show(scores: TeamScores, winners: Winners, myTeam: TeamId | null): void {
    const result = endResult(scores, winners, myTeam);
    setText(headline, result.headline);
    setAttribute(headline, "data-result", result.kind);
    setText(own, result.own);
    setAttribute(screen, "data-winner", result.kind === "win" ? String(result.winners[0]) : result.kind);
    result.rows.forEach((data, index) => {
      const { node, name, counter, rank } = rows[index]!;
      setText(name, data.name);
      setText(rank, String(data.rank));
      counter.show(data.score);
      setAttribute(node, "aria-label", data.label);
      setAttribute(node, "style", `--team-color:${data.color};--height:${data.height}%`);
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
