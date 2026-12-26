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

/** The speed meter shows km/h, like the admin panel; the game speed is in m/s. A missing, negative or endless value is 0. */
export function speedKmh(metersPerSecond: number | undefined): number {
  if (typeof metersPerSecond !== "number" || !Number.isFinite(metersPerSecond) || metersPerSecond <= 0) return 0;
  return Math.round(metersPerSecond * 3.6);
}

/**
 * How many of the `steps` faces of the speed meter are lit. The dial ends at the top speed in force, so
 * the last (red) face is lit only close to the limit, whatever the admin sets it to.
 */
export function speedSteps(speed: number | undefined, topSpeed: number | undefined, steps: number): number {
  if (typeof speed !== "number" || !Number.isFinite(speed) || speed <= 0) return 0;
  const top = typeof topSpeed === "number" && Number.isFinite(topSpeed) && topSpeed > 0 ? topSpeed : DEFAULT_TOP_SPEED;
  return Math.min(steps, Math.round((speed / top) * steps));
}
/** m/s, the start value of the server, until its value comes. */
const DEFAULT_TOP_SPEED = 35;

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

export interface Standing {
  /** 1 for the most points; teams with the same points share a place. */
  rank: number;
  /** Where the team stands in the row, 0 (left) to 3 (right). */
  slot: number;
}

/**
 * The places of the teams, in the order of `rows`. `before` is the row as it stands now (the slot
 * of each team): teams with the same points keep that order, so a team moves only when it really
 * goes past another one.
 */
export function standings(rows: readonly HudScoreRow[], before: readonly number[]): Standing[] {
  const order = rows.map((_, i) => i).sort((a, b) => rows[b]!.score - rows[a]!.score || before[a]! - before[b]!);
  return rows.map((row, i) => ({
    rank: 1 + rows.filter((other) => other.score > row.score).length,
    slot: order.indexOf(i),
  }));
}

/** How urgent the clock is: calm, the last minute, or the last 15 seconds. */
export function clockState(seconds: number): "calm" | "soon" | "last" {
  const left = Number.isFinite(seconds) ? seconds : 0;
  return left > 60 ? "calm" : left > 15 ? "soon" : "last";
}

/** The digits of a number for `places` rolling wheels, right to left filled; null is a wheel that is not used. */
export function wheelDigits(value: number, places: number): (number | null)[] {
  const text = String(Math.min(cleanScore(value), 10 ** places - 1)).padStart(places, " ");
  return Array.from(text, (c) => (c === " " ? null : Number(c)));
}
