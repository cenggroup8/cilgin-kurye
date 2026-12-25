// What the end screen shows: the winner (or a draw) and the points of all teams. No DOM.
//
// M1 decides who won, so the winners come from the state. The page only sorts
// the scores and writes the words.

import { TEAMS } from "./lobby-model.ts";
import type { TeamId, TeamScores, Winners } from "./placeholder-types.ts";
import { TEXT } from "./texts.ts";

export interface ScoreRow {
  team: TeamId;
  name: string;
  color: string;
  score: number;
  winner: boolean;
  mine: boolean;
  /** 1 for the most points; teams with the same points share a place. */
  rank: number;
  /** Height of the column of the team in percent; the best team has 100. */
  height: number;
  /** For example "Blue · 12 · Winner · Your team". */
  label: string;
}

export interface EndResult {
  /** One winning team, several winning teams (a draw), or no winner in the data. */
  kind: "win" | "draw" | "none";
  winners: TeamId[];
  headline: string;
  /** What the result means for this player, or "" when the own team is not known. */
  own: string;
  /** All four teams, best first; the same score keeps the team order. */
  rows: ScoreRow[];
}

function cleanScore(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** "Blue", "Blue and Green", "Blue, Green and Purple". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} ${TEXT.end.and} ${names[names.length - 1]}`;
}

/** The lowest column still has room for the name and the points. */
const LOWEST = 40;

function ownLine(kind: EndResult["kind"], mine: ScoreRow | undefined): string {
  if (!mine || kind === "none") return "";
  if (!mine.winner) return TEXT.end.yourRank(mine.rank);
  return kind === "win" ? TEXT.end.youWon : TEXT.end.youShare;
}

export function endResult(scores: TeamScores, winners: Winners, myTeam: TeamId | null): EndResult {
  const winning = TEAMS.filter((t) => winners.includes(t.id));
  const winningIds = winning.map((t) => t.id);

  const all = TEAMS.map(({ id }) => cleanScore(scores[id]));
  const best = Math.max(...all);

  const rows: ScoreRow[] = TEAMS.map(({ id, name, color }) => {
    const score = cleanScore(scores[id]);
    const winner = winningIds.includes(id);
    const mine = myTeam === id;
    let label = `${name} · ${score}`;
    if (winner) label += ` · ${TEXT.end.winner}`;
    if (mine) label += ` · ${TEXT.end.yours}`;
    const rank = 1 + all.filter((other) => other > score).length;
    const height = Math.round(best === 0 ? LOWEST : LOWEST + ((100 - LOWEST) * score) / best);
    return { team: id, name, color, score, winner, mine, rank, height, label };
  }).sort((a, b) => b.score - a.score || a.team - b.team);

  const kind = winning.length === 0 ? "none" : winning.length === 1 ? "win" : "draw";
  const headline = kind === "none" ? TEXT.end.title
    : kind === "win" ? TEXT.end.wins(winning[0]!.name)
    : TEXT.end.draw(listNames(winning.map((t) => t.name)));
  return { kind, winners: winningIds, headline, own: ownLine(kind, rows.find((row) => row.mine)), rows };
}
