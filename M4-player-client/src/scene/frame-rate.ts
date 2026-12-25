const WINDOW_MS = 500;
/** A frame may come this much before its time: the clock of a browser is not exact. */
const SLACK_MS = 3;

export class FrameRate {
  fps = 0;
  private limitFps: number | null = null;
  /** When the next frame is due while there is a limit. */
  private due = -Infinity;
  private windowStart = -1;
  private frames = 0;
  private pending = 0;

  get limit(): number | null {
    return this.limitFps;
  }

  set limit(value: number | null) {
    this.limitFps = value && value > 0 ? Math.min(240, Math.max(10, value)) : null;
  }

  frame(now: number, dt: number): number | null {
    this.pending += dt;
    if (this.limitFps !== null) {
      if (now < this.due - SLACK_MS) return null;
      // The next one is counted from the plan and not from now, so one late frame does not make all others late.
      const step = 1000 / this.limitFps;
      this.due = Math.max(this.due + step, now + step / 2);
    }
    if (this.windowStart < 0) this.windowStart = now;
    this.frames++;
    if (now - this.windowStart >= WINDOW_MS) {
      this.fps = Math.round((this.frames * 1000) / (now - this.windowStart));
      this.frames = 0;
      this.windowStart = now;
    }
    const step = this.pending;
    this.pending = 0;
    return step;
  }
}
