// Graph engine, drawing part (M5-4, #51).
//
// Draws the graphs of `GraphModel` with uPlot, a small chart library for time series
// (about 50 KB, MIT; K15 in #22). Every graph shows the change marks as thin vertical lines
// with the parameter's name; the seismic graph also shows each earthquake with its strength,
// zone and source.
//
// For a long run: the model keeps at most 15 minutes, a graph draws only its window, and a
// redraw happens at most once per frame, only when new data came, and not while the tab is
// hidden.

import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import './graphs.css';
import { teamLogo } from '../ui/teamBadge.ts';
import type { AdminUpdate } from '../comm/connection.ts';
import { chartData, chartsInUse, isSummaryLine, onlyPlayer, shownAtStart, TEAM_NAMES, withAverage, type ChartData, type ChartDef } from './charts.ts';
import { csvFileName, csvRows, toCsv } from './csv.ts';
import { GraphModel, type Mark } from './model.ts';

export interface GraphsOptions {
  /** Where the graphs go (the "Grafikler" panel). */
  root: HTMLElement;
  /** Where the seismic graph goes (the earthquake panel). Default: with the others. */
  seismicRoot?: HTMLElement;
  /** The communication manager of M5-1 (`AdminConnection`). */
  connection: { subscribe(listener: (e: AdminUpdate) => void): () => void };
  model?: GraphModel;
  /** The name of the player in a place, for the legends "Oyuncu 1" …; `undefined`: the place is empty or unknown. */
  playerName?: (index: number) => string | undefined;
  /** Only the graphs of this group, without the group menu (the network page shows only `net`). */
  group?: string;
  /** One player (0-based place) to show alone, or null for all of them with their average (the network page). */
  focus?: () => number | null;
  /** Readable text of a change mark (`net.0.up.delay_ms` → "Oyuncu 1 · giden gecikme"). Default: the name. */
  markText?: (label: string) => string;
}

export interface Graphs {
  /** The names of the players changed: the legends are written again. */
  refresh(): void;
  readonly model: GraphModel;
  /** Draw now (tests and the demo). */
  render(): void;
  destroy(): void;
}

const WINDOWS: ReadonlyArray<readonly [string, number]> = [['1 dk', 60_000], ['2 dk', 120_000], ['5 dk', 300_000], ['Tümü', Infinity]];
const GROUPS: ReadonlyArray<readonly [string, string]> = [['', 'Bütün grafikler'], ['game', 'Oyun'], ['net', 'Ağ']];
const CHANGE_COLOR = '#38bdf8';
const QUAKE_COLOR = '#f87171';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

interface Card {
  chart: ChartDef;
  figure: HTMLElement;
  plotBox: HTMLElement;
  /** The box that names the marks under the pointer. */
  tip: HTMLElement;
  /** Under the graph: how to open the hidden lines. */
  note: HTMLElement;
  /** Lines the admin opened or closed in the legend; they keep that state when the graph is built again. */
  shown: Map<string, boolean>;
  empty: HTMLElement;
  plot?: uPlot;
  /** Line names of the current plot; a new line builds the plot again. */
  lineKey: string;
  data?: ChartData;
  observer?: ResizeObserver;
}

export function mountGraphs(opts: GraphsOptions): Graphs {
  const model = opts.model ?? new GraphModel();
  const root = opts.root;
  root.classList.add('ck-graphs');

  // ---- bar: window, group, CSV ----
  const bar = el('div', 'graphs-bar');
  const windowSelect = el('select');
  windowSelect.setAttribute('aria-label', 'Zaman aralığı');
  for (const [label, ms] of WINDOWS) windowSelect.append(new Option(label, String(ms)));
  windowSelect.value = '120000';
  const groupSelect = el('select');
  groupSelect.setAttribute('aria-label', 'Grafik grubu');
  for (const [value, label] of GROUPS) groupSelect.append(new Option(label, value));
  if (opts.group !== undefined) {
    groupSelect.value = opts.group;
    groupSelect.hidden = true;
  }
  const csvButton = el('button', 'graphs-csv', 'CSV indir');
  csvButton.type = 'button';
  const status = el('p', 'graphs-status');
  status.setAttribute('role', 'status');
  bar.append(windowSelect, groupSelect, csvButton, status);
  const grid = el('div', 'graphs-grid');
  const waiting = el('p', 'graphs-waiting', 'Sunucudan ilk metrikler bekleniyor…');
  root.replaceChildren(bar, waiting, grid);

  const cards = new Map<string, Card>();
  let drawnVersion = -1;
  let frame = 0;

  function windowRange(): [number, number] {
    const to = model.latestTime();
    const ms = Number(windowSelect.value);
    // Before the window is full, it starts at the first value, so a new game is not a thin
    // line at the right edge.
    const from = Number.isFinite(ms) ? Math.max(to - ms, model.earliestTime()) : model.earliestTime();
    return [from, Math.max(to, from + 10_000)];
  }

  function makeCard(chart: ChartDef): Card {
    const figure = el('figure', `graph-card graph-${chart.group}`);
    figure.dataset.chart = chart.id;
    const caption = el('figcaption');
    const title = el('span', 'graph-title', chart.title);
    if (chart.unit) title.append(el('span', 'graph-unit', ` · ${chart.unit}`));
    caption.append(title);
    if (chart.hint) caption.append(el('span', 'graph-hint', chart.hint));
    const plotBox = el('div', 'graph-plot');
    const tip = el('div', 'graph-tip');
    tip.hidden = true;
    plotBox.append(tip);
    const empty = el('p', 'graph-empty', 'Bu aralıkta değer yok.');
    const note = el('p', 'graph-note', 'Oyuncuları ya da takımları tek tek görmek için alttaki adlara tıklayın.');
    note.hidden = true;
    figure.append(caption, plotBox, note, empty);
    const card: Card = { chart, figure, plotBox, tip, note, shown: new Map(), empty, lineKey: '' };
    const target = chart.id === 'seismic' && opts.seismicRoot ? opts.seismicRoot : grid;
    target.append(figure);
    if (typeof ResizeObserver !== 'undefined') {
      card.observer = new ResizeObserver(() => card.plot?.setSize(size(card)));
      card.observer.observe(plotBox);
    }
    return card;
  }

  /** "Oyuncu 3" → the name of player 2 when it is known; other lines keep their label. */
  function labelOf(line: string): string {
    const m = /^Oyuncu (\d+)$/.exec(line);
    return m ? opts.playerName?.(Number(m[1]) - 1) ?? line : line;
  }
  /** The lines of a plot with their labels: a new name builds the plot again. */
  function lineKeyOf(data: ChartData): string {
    return data.lines.map((l) => `${l.metric}=${labelOf(l.name)}`).join('|');
  }

  function size(card: Card): { width: number; height: number } {
    return { width: Math.max(280, card.plotBox.clientWidth), height: card.chart.id === 'seismic' ? 260 : 290 };
  }

  /** Under the pointer: the names of the marks of the nearest group, at most five. */
  function showTip(u: uPlot, card: Card): void {
    const left = u.cursor.left ?? -1;
    const marks = card.data?.marks ?? [];
    const group = left < 0 ? undefined : markGroups(u, marks).find((g) => Math.abs(g.x - left) <= MARK_GROUP_PX);
    if (!group) {
      card.tip.hidden = true;
      return;
    }
    const text = (m: Mark) => (m.kind === 'quake' ? m.label : opts.markText?.(m.label) ?? m.label);
    const names = [...new Set(group.marks.map(text))];
    const lines = names.slice(0, 5);
    if (names.length > 5) lines.push(`ve ${names.length - 5} değişiklik daha`);
    card.tip.replaceChildren(el('strong', '', clock(group.marks[0]!.time / 1000)), ...lines.map((l) => el('span', '', l)));
    card.tip.hidden = false;
    const plotLeft = u.bbox.left / (devicePixelRatio || 1);
    const x = plotLeft + group.x;
    const room = card.plotBox.clientWidth;
    card.tip.style.left = `${Math.min(Math.max(0, x + 10), Math.max(0, room - 260))}px`;
  }

  function buildPlot(card: Card, data: ChartData): void {
    card.plot?.destroy();
    const unit = card.chart.unit;
    const lineShown = (name: string) => card.shown.get(name) ?? shownAtStart(data, name);
    const options: uPlot.Options = {
      ...size(card),
      // The window is chosen by the bar, not by the data.
      scales: { x: { time: true, auto: false, range: () => { const [f, t] = windowRange(); return [f / 1000, t / 1000]; } } },
      series: [
        { label: 'Saat', value: (_u: uPlot, v: number | null) => (v === null ? '—' : clock(v)) },
        ...data.lines.map((l) => ({
          label: labelOf(l.name),
          stroke: l.color,
          width: isSummaryLine(l.name) ? 3 : 2.25,
          show: lineShown(l.name),
          spanGaps: true,
          points: { show: card.chart.points ?? false, size: 8, width: 2, fill: l.color },
          // A delivery is one event: its dots stand alone, no line joins two deliveries.
          ...(card.chart.points ? { paths: () => null } : {}),
          // Without the pointer over the graph the legend shows the newest value of each line.
          value: (u: uPlot, v: number | null, sidx: number, idx: number | null) => {
            const shown = idx === null ? lastValue(u.data[sidx] as Array<number | null>) : v;
            return shown === null || shown === undefined ? '—' : `${round(shown)}${unit ? ` ${unit}` : ''}`;
          },
        })),
      ],
      axes: [
        {
          stroke: '#cbd5e1', font: AXIS_FONT, size: 34, space: 90, gap: 6,
          grid: { stroke: 'rgba(148,163,184,.10)', width: 1 }, ticks: { show: false },
          values: (_u: uPlot, splits: number[]) => splits.map(clock),
        },
        {
          stroke: '#cbd5e1', font: AXIS_FONT, size: 62, space: 44, gap: 6,
          grid: { stroke: 'rgba(148,163,184,.10)', width: 1 }, ticks: { show: false },
          values: (_u: uPlot, splits: number[]) => axisNumbers(splits),
        },
      ],
      legend: { live: true },
      cursor: { drag: { x: false, y: false }, points: { size: 9 } },
      hooks: {
        draw: [(u: uPlot) => drawMarks(u, card.data?.marks ?? [])],
        setCursor: [(u: uPlot) => showTip(u, card)],
        // A click on a name in the legend opens or closes that line; remember it for the next build.
        setSeries: [(_u: uPlot, sidx: number | null, o: uPlot.Series) => {
          const line = sidx === null ? undefined : card.data?.lines[sidx - 1];
          if (line && o.show !== undefined) card.shown.set(line.name, o.show);
          card.note.hidden = !card.data?.lines.some((l) => !(card.shown.get(l.name) ?? shownAtStart(card.data!, l.name)));
        }],
      },
    };
    card.plot = new uPlot(options, toAligned(data), card.plotBox);
    card.lineKey = lineKeyOf(data);
    // uPlot opens and closes a line only on a click on its name; the whole chip (name and value) acts as one button here.
    card.plotBox.querySelectorAll<HTMLTableRowElement>('.u-legend .u-series').forEach((row, i) => {
      if (i === 0) return;
      const name = row.querySelector('th');
      if (!name) return;
      // The line of a team: its logo, and its name in the letters of the logo.
      const team = TEAM_NAMES.indexOf(data.lines[i - 1]?.name ?? '');
      const label = name.querySelector<HTMLElement>('.u-label');
      if (team >= 0 && label) {
        label.classList.add('team-word');
        label.dataset.team = String(team);
        label.before(teamLogo(team));
      }
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      row.addEventListener('click', (e) => {
        if (!name.contains(e.target as Node)) name.click();
      });
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          name.click();
        }
      });
    });
  }

  /** The graphs are on pages that are hidden most of the time: nothing is drawn for a page nobody sees. */
  const offScreen = () =>
    typeof document !== 'undefined' &&
    (document.hidden || (!!root.closest('[hidden]') && !(opts.seismicRoot && !opts.seismicRoot.closest('[hidden]'))));

  function render(): void {
    frame = 0;
    if (offScreen()) return;
    drawnVersion = model.version;
    const [from, to] = windowRange();
    const group = groupSelect.value;
    const charts = chartsInUse(model);
    waiting.hidden = charts.length > 0;
    for (const chart of charts) {
      let card = cards.get(chart.id);
      if (!card) cards.set(chart.id, (card = makeCard(chart)));
      const shown = !group || chart.group === group || (chart.id === 'seismic' && opts.group === undefined);
      card.figure.hidden = !shown;
      if (!shown) continue;
      const focus = opts.focus?.() ?? null;
      const raw = chartData(model, chart, from, to);
      const data = focus !== null ? onlyPlayer(raw, focus) : withAverage(chart, raw);
      card.data = data;
      card.note.hidden = focus !== null || !data.lines.some((l) => !(card.shown.get(l.name) ?? shownAtStart(data, l.name)));
      const hasValues = data.times.length > 0 && data.lines.length > 0;
      card.empty.hidden = hasValues;
      card.empty.textContent = focus !== null && raw.lines.length > 0 ? 'Bu oyuncunun bu grafikte değeri yok.' : 'Bu aralıkta değer yok.';
      card.plotBox.hidden = !hasValues;
      if (!hasValues) continue;
      const key = lineKeyOf(data);
      if (!card.plot || key !== card.lineKey) buildPlot(card, data);
      else card.plot.setData(toAligned(data), true);
    }
    status.textContent = statusText();
  }

  function statusText(): string {
    const link = model.connection === 'connected' ? 'Bağlı' : model.connection === 'replaced' ? 'Başka bir sekme yönetiyor' : 'Yeniden bağlanıyor…';
    const board = model.boardConnected === null ? '' : model.boardConnected ? ' · tahta bağlı' : ' · tahta bağlı değil';
    const marks = model.allMarks();
    const changes = marks.filter((m) => m.kind === 'change').length;
    const quakes = marks.length - changes;
    return `${link}${board} · ${changes} değişiklik, ${quakes} deprem işareti`;
  }

  function schedule(): void {
    if (frame || model.version === drawnVersion || offScreen()) return;
    frame = requestAnimationFrame(render);
  }

  const stop = opts.connection.subscribe((e) => {
    if (model.apply(e)) schedule();
  });
  const redraw = () => { drawnVersion = -1; schedule(); };
  windowSelect.addEventListener('change', redraw);
  groupSelect.addEventListener('change', redraw);
  document.addEventListener('visibilitychange', redraw);
  // The router tells when a page is shown: the graphs that were skipped are drawn then.
  window.addEventListener('ck-page-shown', redraw);
  csvButton.addEventListener('click', () => {
    const rows = csvRows(model);
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = el('a');
    a.href = url;
    a.download = csvFileName(model.latestTime());
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = `${rows.length} satır CSV olarak indirildi.`;
  });

  return {
    model,
    render,
    refresh() {
      drawnVersion = -1;
      schedule();
    },
    destroy() {
      stop();
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', redraw);
      window.removeEventListener('ck-page-shown', redraw);
      for (const c of cards.values()) {
        c.observer?.disconnect();
        c.plot?.destroy();
        c.figure.remove();
      }
      cards.clear();
    },
  };
}

function toAligned(d: ChartData): uPlot.AlignedData {
  return [d.times.map((t) => t / 1000), ...d.values] as uPlot.AlignedData;
}

const timeFormat = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Seconds (uPlot's time) to "13:58:30". */
function clock(seconds: number): string {
  return timeFormat.format(seconds * 1000);
}

function lastValue(values: ReadonlyArray<number | null> | undefined): number | null {
  if (!values) return null;
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null && values[i] !== undefined) return values[i]!;
  return null;
}

/** Numbers of the value axis with as many decimals as the step needs: 0, 50, 100 or 0.5, 1.0, 1.5. */
function axisNumbers(splits: number[]): string[] {
  const step = splits.length > 1 ? Math.abs(splits[1]! - splits[0]!) : 1;
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return splits.map((v) => v.toLocaleString('tr-TR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
}

function round(v: number): string {
  if (Number.isInteger(v)) return v.toLocaleString('tr-TR');
  const a = Math.abs(v);
  const decimals = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  return v.toLocaleString('tr-TR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

const AXIS_FONT = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
/** Marks closer than this (CSS pixels) are one group: one line, one count, one tip. */
const MARK_GROUP_PX = 26;

interface MarkGroup { x: number; marks: Mark[] }

/** The marks in the plot area, joined when they are closer than MARK_GROUP_PX. x is in CSS pixels. */
function markGroups(u: uPlot, marks: readonly Mark[]): MarkGroup[] {
  const groups: MarkGroup[] = [];
  const width = u.bbox.width / (devicePixelRatio || 1);
  for (const m of [...marks].sort((a, b) => a.time - b.time)) {
    const x = u.valToPos(m.time / 1000, 'x');
    if (x < 0 || x > width) continue;
    const last = groups[groups.length - 1];
    if (last && x - last.x < MARK_GROUP_PX) last.marks.push(m);
    else groups.push({ x, marks: [m] });
  }
  return groups;
}

/**
 * A thin vertical line for every group of marks, with a small flag on top (red for an earthquake)
 * and the number of changes when there is more than one. No names on the graph: they are in the
 * tip under the pointer, so nothing is written over the lines.
 */
function drawMarks(u: uPlot, marks: readonly Mark[]): void {
  if (marks.length === 0) return;
  const ctx = u.ctx;
  const dpr = devicePixelRatio || 1;
  const { left, top, height } = u.bbox;
  ctx.save();
  ctx.font = `600 ${10 * dpr}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const g of markGroups(u, marks)) {
    const quake = g.marks.some((m) => m.kind === 'quake');
    const color = quake ? QUAKE_COLOR : CHANGE_COLOR;
    const x = Math.round(left + g.x * dpr) + 0.5;
    ctx.strokeStyle = color;
    ctx.globalAlpha = quake ? 0.9 : 0.45;
    ctx.lineWidth = (quake ? 2 : 1) * dpr;
    ctx.setLineDash(quake ? [] : [3 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(x, top + 8 * dpr);
    ctx.lineTo(x, top + height);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, top + 6 * dpr, (g.marks.length > 1 ? 7 : 4) * dpr, 0, Math.PI * 2);
    ctx.fill();
    if (g.marks.length > 1) {
      ctx.fillStyle = '#0f172a';
      ctx.fillText(g.marks.length > 99 ? '99+' : String(g.marks.length), x, top + 6.5 * dpr);
    }
  }
  ctx.restore();
}
