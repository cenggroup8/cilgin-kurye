// What the countdown screen shows. No DOM.

import {
  COUNTDOWN_FROM,
  COUNTDOWN_GO_TICKS,
  COUNTDOWN_NUMBER_TICKS,
  type CountdownTicksLeft,
} from "./placeholder-types.ts";
import { TEXT } from "./texts.ts";

/**
 * The number to show: 3, 2 or 1, 0 for "go", and null when the value is not known:
 * 180 to 133 ticks show 3, 132 to 85 show 2, 84 to 37 show 1, the last 36 "go".
 */
export function countdownNumber(ticksLeft: CountdownTicksLeft): number | null {
  if (ticksLeft === undefined || !Number.isFinite(ticksLeft)) return null;
  if (ticksLeft <= COUNTDOWN_GO_TICKS) return 0;
  return Math.min(COUNTDOWN_FROM, Math.ceil((ticksLeft - COUNTDOWN_GO_TICKS) / COUNTDOWN_NUMBER_TICKS));
}

export function countdownText(ticksLeft: CountdownTicksLeft): string {
  const n = countdownNumber(ticksLeft);
  if (n === null) return TEXT.countdown.unknown;
  return n === 0 ? TEXT.countdown.go : String(n);
}
