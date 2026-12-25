// The frame meter of the game screen (☰ > "FPS göstergesi"): how many frames the phone draws in a second,
// the slowest frame, the time of our own code in a frame, and how much was drawn. With it a player can
// say more than "it stutters": many triangles, slow code, or a phone that holds the frames at 30 itself.

import { el } from '../dom.ts';

/** What was drawn in the last frame. */
export interface PerfDrawn {
  calls: number;
  triangles: number;
  width: number;
  height: number;
  level: string;
}

export interface PerfSummary {
  fps: number;
  /** Longest time between two frames, ms. */
  worst: number;
  /** Shortest time between two frames, ms. */
  best: number;
  /** Middle time of our own code in a frame, ms. */
  code: number;
}

const WINDOW_MS = 500;

/** Counts the frames of half a second. */
export class PerfMeter {
  private start = -1;
  private last = -1;
  private frames = 0;
  private worst = 0;
  private best = Infinity;
  private code = 0;

  /** One drawn frame at `now` (ms) whose code took `code` ms. Every half a second it gives the summary. */
  frame(now: number, code: number): PerfSummary | null {
    if (this.last < 0 || now - this.last > 1000) {
      this.reset(now);
      return null;
    }
    const gap = now - this.last;
    this.last = now;
    this.frames++;
    this.worst = Math.max(this.worst, gap);
    this.best = Math.min(this.best, gap);
    this.code += code;
    const time = now - this.start;
    if (time < WINDOW_MS) return null;
    const out = { fps: Math.round((this.frames * 1000) / time), worst: Math.round(this.worst), best: Math.round(this.best), code: Math.round((this.code / this.frames) * 10) / 10 };
    this.reset(now);
    return out;
  }

  private reset(now: number): void {
    this.start = this.last = now;
    this.frames = 0;
    this.worst = 0;
    this.best = Infinity;
    this.code = 0;
  }
}

const number = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');

/** `limit` is the limit of the admin; null: none. */
export function perfLines(p: PerfSummary, drawn: PerfDrawn, limit: number | null): string[] {
  const lines = [
    `${p.fps} FPS`,
    `en yavaş ${p.worst} ms`,
    `kod ${p.code} ms`,
    `${number(drawn.triangles)} üçgen`,
    `${drawn.calls} çizim`,
    `${drawn.width}×${drawn.height} ${drawn.level}`,
  ];
  if (limit !== null) lines.push(`panel sınırı ${limit}`);
  // Every frame waits at least 30 ms although our code is quick: the browser holds the frames, not the game.
  else if (p.best >= 30 && p.fps >= 27 && p.code < 12) lines.push('Düşük Güç Modu?');
  return lines;
}

export interface PerfView {
  show(on: boolean): void;
  frame(now: number, code: number, drawn: () => PerfDrawn, limit: number | null): void;
}

export function createPerfView(root: HTMLElement): PerfView {
  const doc = root.ownerDocument;
  const box = el(doc, 'div', { class: 'hud-perf', 'data-hidden': 'true' });
  const lines = Array.from({ length: 7 }, () => {
    const line = el(doc, 'div', {});
    box.append(line);
    return line;
  });
  root.append(box);
  const meter = new PerfMeter();
  let on = false;
  return {
    show(next) {
      on = next;
      box.setAttribute('data-hidden', on ? 'false' : 'true');
    },
    frame(now, code, drawn, limit) {
      if (!on) return;
      const summary = meter.frame(now, code);
      if (!summary) return;
      const text = perfLines(summary, drawn(), limit);
      lines.forEach((line, i) => { line.textContent = text[i] ?? ''; });
      box.setAttribute('data-state', summary.fps >= 50 ? 'good' : summary.fps >= 35 ? 'fair' : 'bad');
    },
  };
}
