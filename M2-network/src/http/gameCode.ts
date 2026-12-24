import { randomInt } from "node:crypto";

/** Wrong codes that one address may send in `WRONG_WINDOW_MS`. After that it has to wait. */
export const MAX_WRONG = 10;
export const WRONG_WINDOW_MS = 60_000;

/** The six digit game code that phones type or scan to join. */
export class GameCode {
  private code: string;
  /** Wrong codes of each address since `since`. */
  private readonly wrong = new Map<string, { count: number; since: number }>();

  constructor(initial?: string, private readonly now: () => number = Date.now) {
    this.code = initial ?? GameCode.random();
  }

  static random(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, "0");
  }

  get value(): string {
    return this.code;
  }

  /** Makes a new code that is different from the current one. */
  renew(): string {
    let next = GameCode.random();
    while (next === this.code) next = GameCode.random();
    this.code = next;
    return next;
  }

  matches(input: unknown): boolean {
    return typeof input === "string" && input === this.code;
  }

  /**
   * Like `matches`, for a code that came over the network. Six digits can be guessed by a
   * program, so an address with too many wrong codes gets "wait", also for the right one,
   * until a minute after its first wrong code.
   */
  check(input: unknown, from: string): "ok" | "wrong" | "wait" {
    const now = this.now();
    for (const [address, w] of this.wrong) if (now - w.since >= WRONG_WINDOW_MS) this.wrong.delete(address);
    const w = this.wrong.get(from);
    if (w && w.count >= MAX_WRONG) return "wait";
    if (this.matches(input)) return "ok";
    if (w) w.count++;
    else this.wrong.set(from, { count: 1, since: now });
    return "wrong";
  }
}
