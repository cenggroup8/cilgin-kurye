// What the HUD shows at the top of the game screen. No DOM.

import { TEAMS } from "../lobby-model.ts";
import type { TeamId, TeamScores } from "../placeholder-types.ts";
import { TEXT } from "../texts.ts";

/** "m:ss". A negative, missing or endless value shows "0:00"; a fraction is cut down. */
export function formatTime(seconds: number): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** The speed meter shows km/h; the game speed is in m/s. A missing, negative or endless value is 0. */
export function speedKmh(metersPerSecond: number | undefined): number {
  if (typeof metersPerSecond !== "number" || !Number.isFinite(metersPerSecond) || metersPerSecond <= 0) return 0;
  return Math.round(metersPerSecond * 3.6);
}

export interface HudScoreRow {
  team: TeamId;
  name: string;
  color: string;
  score: number;
  /** This is the team of this phone. */
  mine: boolean;
}

function cleanScore(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** The four teams in the order of the lobby (blue, green, purple, yellow). Not sorted by points. */
export function scoreRows(scores: TeamScores, myTeam: TeamId | null): HudScoreRow[] {
  return TEAMS.map(({ id, name, color }) => ({
    team: id,
    name,
    color,
    score: cleanScore(scores[id]),
    mine: myTeam === id,
  }));
}

/** The text of the penalty countdown, or null when the player does not wait. Seconds are rounded up. */
export function penaltyText(seconds: number): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return null;
  return TEXT.hud.penalty(Math.ceil(seconds));
}

/** The teams with the most points. Nobody leads before the first point; teams with the same points lead together. */
export function leaders(rows: readonly HudScoreRow[]): ReadonlySet<TeamId> {
  const best = Math.max(0, ...rows.map((row) => row.score));
  return new Set(best === 0 ? [] : rows.filter((row) => row.score === best).map((row) => row.team));
}

/** The colour of the clock, like a traffic light: green, yellow in the last minute, red in the last 15 seconds. */
export function clockLight(seconds: number): "green" | "yellow" | "red" {
  const left = Number.isFinite(seconds) ? seconds : 0;
  return left > 60 ? "green" : left > 15 ? "yellow" : "red";
}

export const DOT_ROWS = 7;
export const DOT_COLUMNS = 5;

/** The digits of the clock as 5 × 7 lamps, row by row from the top; "#" is a lamp that is on. */
const DIGITS: readonly string[] = [
  ".###.#...##...##...##...##...#.###.",
  "..#...##....#....#....#....#...###.",
  ".###.#...#....#...#...#...#...#####",
  ".###.#...#....#..##.....##...#.###.",
  "...#...##..#.#.#..#.#####...#....#.",
  "######....####.....#....##...#.###.",
  ".###.#....#....####.#...##...#.###.",
  "#####....#...#...#...#....#....#...",
  ".###.#...##...#.###.#...##...#.###.",
  ".###.#...##...#.####....#....#.###.",
];

/** Which of the 35 lamps of one digit are on. Anything that is not a digit leaves them all off. */
export function digitDots(digit: string): boolean[] {
  const shape = /^[0-9]$/.test(digit) ? DIGITS[Number(digit)]! : ".".repeat(DOT_ROWS * DOT_COLUMNS);
  return Array.from(shape, (lamp) => lamp === "#");
}
