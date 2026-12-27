import type { Parameter } from '../comm/protocol.ts';
import { formatValue } from './paramModel.ts';

// The small graph of a parameter that was changed (M5-2): its value over time, from the value it had
// to the one that is chosen now. It opens while the pointer or the focus is on the parameter.

/** The value from this time (ms) on. */
export interface Change { time: number; value: number }

const MAX_CHANGES = 200;

/** The values of every parameter since the page was opened. */
export class ParamHistory {
  private readonly changes = new Map<string, Change[]>();

  /** The value in force now. The same value again adds nothing. */
  record(name: string, value: number, time = Date.now()): void {
    const list = this.changes.get(name);
    if (!list) this.changes.set(name, [{ time, value }]);
    else if (list.at(-1)!.value !== value) {
      list.push({ time, value });
      if (list.length > MAX_CHANGES) list.shift();
    }
  }

  of(name: string): readonly Change[] {
    return this.changes.get(name) ?? [];
  }
}

const W = 240;
const H = 92;
/** The part of the width where the chosen value stands, right of "now", while it is not sent yet. */
const NEXT = 56;

export interface HistoryLine {
  /** The steps up to now. */
  path: string;
  /** From now to the chosen value, or '' when nothing waits to be sent. */
  next: string;
  end: { x: number; y: number };
  /** Milliseconds from the left edge to now. */
  span: number;
}

/** The step line in a box of `W` × `H`. It starts a little before the first change, so the old value can be seen. */
export function historyLine(changes: readonly Change[], chosen: number | null, now: number): HistoryLine {
  const first = changes[1]?.time ?? now;
  const span = Math.max(10_000, (now - first) * 1.25);
  const from = now - span;
  const right = chosen === null ? W - 8 : W - NEXT;
  const values = [...changes.map((c) => c.value), ...(chosen === null ? [] : [chosen])];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const x = (time: number) => Math.round(Math.max(0, (time - from) / span) * right * 10) / 10;
  const y = (value: number) => (high === low ? H / 2 : Math.round((8 + (1 - (value - low) / (high - low)) * (H - 16)) * 10) / 10);
  let path = `M0 ${y(changes[0]!.value)}`;
  for (const c of changes.slice(1)) path += `H${x(c.time)}V${y(c.value)}`;
  path += `H${right}`;
  const last = y(changes.at(-1)!.value);
  if (chosen === null) return { path, next: '', end: { x: right, y: last }, span };
  return { path, next: `M${right} ${last}V${y(chosen)}H${W - 8}`, end: { x: W - 8, y: y(chosen) }, span };
}

function ago(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} sn önce` : `${Math.round(s / 60)} dk önce`;
}

/** One little window for the whole page. `show` draws it at `anchor`, again and again if needed. */
export function historyPopup() {
  let box: HTMLElement | undefined;
  return {
    show(anchor: HTMLElement, param: Parameter, changes: readonly Change[], chosen: number | null) {
      if (!box) {
        box = document.createElement('div');
        box.className = 'param-history';
        box.setAttribute('role', 'tooltip');
        document.body.append(box);
      }
      const line = historyLine(changes, chosen, Date.now());
      const before = chosen === null ? changes.at(-2)! : changes.at(-1)!;
      const after = chosen ?? changes.at(-1)!.value;
      // Only numbers and fixed words go in here, no text of a player or the server.
      box.innerHTML = `<strong>${formatValue(param, before.value)} → ${formatValue(param, after)}</strong>
        <svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${line.path}"/><path class="next" d="${line.next}"/><circle cx="${line.end.x}" cy="${line.end.y}" r="5"/></svg>
        <span class="param-history-time"><span>${ago(line.span)}</span><span>${chosen === null ? 'şimdi' : 'seçilen'}</span></span>`;
      box.hidden = false;
      // Above the parameter, or below it when there is no room, so the slider stays free.
      const at = anchor.getBoundingClientRect();
      const top = at.top - box.offsetHeight - 8;
      box.style.top = `${top > 90 ? top : at.bottom + 8}px`;
      box.style.left = `${Math.max(8, Math.min(at.right, innerWidth - 8) - box.offsetWidth)}px`;
    },
    hide() {
      if (box) box.hidden = true;
    },
  };
}
