// Short messages on the game screen, one after the other. No DOM, no timer:
// the time comes from an injected clock, so a test can set it.

import type { TeamId, TeamScores } from "../placeholder-types.ts";
import { TEXT } from "../texts.ts";

/** The time in milliseconds. In the browser: `{ now: () => performance.now() }`. */
export interface Clock {
  now(): number;
}

export interface ToastModel {
  /** Adds a message at the end. The same text twice in a row is added once. */
  push(message: string): void;
  /**
   * The message to show now, or null. A message is shown for `durationMs`,
   * counted from the moment it comes to the front; then the next one follows.
   * Asking again gives the same message until its time is over.
   */
  pull(): string | null;
  /** Moves on to the next message when the time of the shown one is over. */
  tick(): void;
}

export interface ToastOptions {
  durationMs: number;
}

export function createToastModel(clock: Clock, options: ToastOptions): ToastModel {
  const { durationMs } = options;
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    throw new RangeError(`Bad toast duration: ${durationMs}`);
  }
  const waiting: string[] = [];
  let current: { message: string; until: number } | null = null;

  function advance(): void {
    const now = clock.now();
    if (current !== null && now >= current.until) current = null;
    if (current === null && waiting.length > 0) {
      current = { message: waiting.shift()!, until: now + durationMs };
    }
  }

  return {
    push(message) {
      advance();
      const last = waiting.length > 0 ? waiting[waiting.length - 1] : current?.message;
      if (message === last) return;
      waiting.push(message);
      advance();
    },
    pull() {
      advance();
      return current === null ? null : current.message;
    },
    tick: advance,
  };
}

function cleanScore(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * How many points the team of this phone gained between two frames, or 0: no team,
 * the first frame (no earlier scores), the same score, a lower score, or the
 * points of another team.
 */
export function scoreGain(
  previous: TeamScores | null | undefined,
  next: TeamScores,
  myTeam: TeamId | null,
): number {
  if (myTeam === null || previous === null || previous === undefined) return 0;
  const gained = cleanScore(next[myTeam]) - cleanScore(previous[myTeam]);
  return gained > 0 ? gained : 0;
}

/**
 * "+N" when the score of this phone's team went up, otherwise null: no team,
 * the first frame (no earlier scores), the same score, a lower score, or the
 * points of another team.
 */
export function scoreToast(
  previous: TeamScores | null | undefined,
  next: TeamScores,
  myTeam: TeamId | null,
): string | null {
  const gained = scoreGain(previous, next, myTeam);
  return gained > 0 ? TEXT.hud.scoreToast(gained) : null;
}

/**
 * The message for a change of the package of this player, or null. The server sends no
 * event for it, only `hasPackage`: false -> true is a pickup, true -> false is a
 * delivery (a fall never takes the package away). `gained` are the points of the own team
 * in the same frame (`scoreGain`): then the delivery and the points are one message.
 * The first frame (`previous` is null or undefined) and an unchanged package give null.
 */
export function packageToast(
  previous: boolean | null | undefined,
  next: boolean,
  gained = 0,
): string | null {
  if (previous === null || previous === undefined || previous === next) return null;
  if (next) return TEXT.hud.packagePicked;
  return gained > 0 ? TEXT.hud.deliveredWith(gained) : TEXT.hud.delivered;
}

/** What the toast needs to know about one game frame. */
export interface ToastFrame {
  phase: string;
  hasPackage: boolean;
  scores: TeamScores;
  myTeam: TeamId | null;
}

/**
 * The one message for the change from the last frame to this one, or null. A pickup or a
 * delivery counts only while the game is running in both frames (not in a pause, not at the
 * end); it comes first and takes the points of a delivery into the same message. Without it,
 * points of the own team (a team mate's delivery) give "+N".
 */
export function frameToast(previous: ToastFrame | null | undefined, next: ToastFrame): string | null {
  const gained = scoreGain(previous?.scores, next.scores, next.myTeam);
  const running = previous?.phase === "playing" && next.phase === "playing";
  const message = running ? packageToast(previous.hasPackage, next.hasPackage, gained) : null;
  return message ?? scoreToast(previous?.scores, next.scores, next.myTeam);
}

/**
 * Keeps the last frame and pushes the message for each new one (`frameToast`) into a toast
 * model. `reset()` forgets the last frame, so the first frame after it gives no message.
 */
export function createFrameToaster(toast: Pick<ToastModel, "push">) {
  let last: ToastFrame | null = null;
  return {
    update(next: ToastFrame): void {
      const message = frameToast(last, next);
      last = next;
      if (message !== null) toast.push(message);
    },
    reset(): void {
      last = null;
    },
  };
}
