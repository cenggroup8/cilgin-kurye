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
import type { AdminUpdate } from '../comm/connection.ts';
import { chartData, chartsInUse, inChartUnit, isMemberLine, isSummaryLine, onlyPlayer, shownAtStart, withAverage, type ChartData, type ChartDef } from './charts.ts';
import { csvFileName, csvRows, toCsv } from './csv.ts';
import { GraphModel, type Mark } from './model.ts';
import { TEAM_NAMES } from '../ui/format.ts';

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

const CURVE = uPlot.paths.spline!();
const STEPS = uPlot.paths.stepped!({ align: 1 });
const MEMBER_NAME = /^Oyuncu \d+$/;
const WINDOWS: ReadonlyArray<readonly [string, number]> = [['1 dk', 60_000], ['2 dk', 120_000], ['5 dk', 300_000], ['Tümü', Infinity]];
const GROUPS: ReadonlyArray<readonly [string, string]> = [['Oyun', 'game'], ['Ağ', 'net'], ['Hepsi', '']];
const CHANGE_COLOR = '#fff4dc';
const QUAKE_COLOR = '#ff5a4f';
/** The surface behind the plot (`--well` in admin.css), for the ring around a dot. */
const SURFACE = '#211d2c';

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
  /** The big number next to the title: the newest value, or the one under the pointer. */
  now: HTMLElement;
  /** Shows the lines of the players, which are closed at first. */
  members: HTMLButtonElement;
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
  let windowMs = 120_000;
  let group = opts.group ?? 'game';
  bar.append(choice('Zaman aralığı', WINDOWS, windowMs, (ms) => { windowMs = ms; redraw(); }));
  if (opts.group === undefined) bar.append(choice('Grafik grubu', GROUPS, group, (g) => { group = g; redraw(); }));
  const csvButton = el('button', 'graphs-csv', 'CSV indir');
  csvButton.type = 'button';
  const status = el('p', 'graphs-status');
  status.setAttribute('role', 'status');
  bar.append(status, csvButton);
  const grid = el('div', 'graphs-grid');
  const waiting = el('p', 'graphs-waiting', 'Sunucudan ilk metrikler bekleniyor…');
  root.replaceChildren(bar, waiting, grid);

  const cards = new Map<string, Card>();
  let drawnVersion = -1;
  let frame = 0;

  function windowRange(): [number, number] {
    const to = model.latestTime();
    // Before the window is full, it starts at the first value, so a new game is not a thin
    // line at the right edge.
    const from = Number.isFinite(windowMs) ? Math.max(to - windowMs, model.earliestTime()) : model.earliestTime();
    return [from, Math.max(to, from + 10_000)];
  }

  function makeCard(chart: ChartDef): Card {
    const figure = el('figure', `graph-card graph-${chart.group}`);
    figure.dataset.chart = chart.id;
    const caption = el('figcaption');
    const title = el('span', 'graph-title', chart.title);
    if (chart.hint) {
      title.title = chart.hint;
      title.append(el('span', 'visually-hidden', `. ${chart.hint}`));
    }
    const now = el('span', 'graph-now');
    const members = el('button', 'graph-members', 'Oyuncular');
    members.type = 'button';
    members.hidden = true;
    members.setAttribute('aria-pressed', 'false');
    members.addEventListener('click', () => {
      const open = members.getAttribute('aria-pressed') !== 'true';
      members.setAttribute('aria-pressed', String(open));
      card.data?.lines.forEach((l, i) => {
        if (isMemberLine(l.name)) card.plot?.setSeries(i + 1, { show: open });
      });
    });
    caption.append(title, members, now);
    const plotBox = el('div', 'graph-plot');
    const tip = el('div', 'graph-tip');
    tip.hidden = true;
    plotBox.append(tip);
    const empty = el('p', 'graph-empty', 'Bu aralıkta değer yok.');
    figure.append(caption, plotBox, empty);
    const card: Card = { chart, figure, plotBox, tip, now, members, shown: new Map(), empty, lineKey: '' };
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
    return { width: Math.max(220, card.plotBox.clientWidth), height: card.chart.id === 'scores' || card.chart.id === 'seismic' ? 210 : 160 };
  }

  /** The number next to the title: the value at `idx` with its time, or the newest value. Several teams have theirs in the legend. */
  function showNow(card: Card, idx: number | null | undefined): void {
    const { data, chart } = card;
    const main = !data ? -1 : data.lines.length === 1 ? 0 : data.lines.findIndex((l) => isSummaryLine(l.name));
    const row = data?.values[main];
    if (!data || !row) {
      card.now.textContent = '';
      return;
    }
    const at = typeof idx === 'number' ? row[idx] : undefined;
    const value = at ?? lastValue(row);
    card.now.replaceChildren(value === null ? '—' : round(value), el('small', '', at === undefined || at === null ? chart.unit : `${chart.unit} · ${clock(data.times[idx!]! / 1000)}`));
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
    const { top } = card.chart;
    const options: uPlot.Options = {
      ...size(card),
      padding: [16, 24, 0, 0],
      // The window is chosen by the bar, not by the data.
      scales: {
        x: { time: true, auto: false, range: () => { const [f, t] = windowRange(); return [f / 1000, t / 1000]; } },
        ...(top === undefined ? {} : { y: { range: (_u: uPlot, min: number | null, max: number | null): uPlot.Range.MinMax => [Math.min(0, min ?? 0), Math.max(top, (max ?? 0) * 1.15)] } }),
      },
      series: [
        { label: 'Saat', value: (_u: uPlot, v: number | null) => (v === null ? '—' : clock(v)) },
        ...data.lines.map((l) => ({
          label: labelOf(l.name),
          stroke: l.color,
          width: data.lines.length === 1 || isSummaryLine(l.name) ? 3 : 2,
          ...(!card.chart.points && (data.lines.length === 1 || isSummaryLine(l.name)) ? { fill: `${l.color}24` } : {}),
          show: lineShown(l.name),
          spanGaps: true,
          points: { show: card.chart.points ?? false, size: 12, width: 2, fill: l.color, stroke: SURFACE },
          // A delivery is one event: its dots stand alone, no line joins two deliveries.
          paths: card.chart.points ? () => null : card.chart.steps ? STEPS : CURVE,
          // Without the pointer over the graph the legend shows the newest value of each line.
          value: (u: uPlot, v: number | null, sidx: number, idx: number | null) => {
            const shown = idx === null ? lastValue(u.data[sidx] as Array<number | null>) : v;
            return shown === null || shown === undefined ? '—' : `${round(shown)}${unit ? ` ${unit}` : ''}`;
          },
        })),
      ],
      axes: [
        {
          stroke: AXIS_COLOR, font: AXIS_FONT, size: 24, gap: 6, grid: { show: false }, ticks: { show: false },
          // Start, middle and now. The exact time is next to the title when the pointer is on the graph.
          splits: (_u: uPlot, _axis: number, min: number, max: number) => [min, (min + max) / 2, max],
          values: (_u: uPlot, splits: number[]) => splits.map((v) => ago(splits[splits.length - 1]! - v)),
        },
        {
          stroke: AXIS_COLOR, font: AXIS_FONT, size: 46, space: 48, gap: 8,
          grid: { stroke: 'rgba(255, 244, 220, .09)', width: 1 }, ticks: { show: false },
          values: (_u: uPlot, splits: number[]) => axisNumbers(splits),
        },
      ],
      legend: { show: data.lines.length > 1, live: true, markers: { fill: (_u: uPlot, i: number) => data.lines[i - 1]?.color ?? '' } },
      cursor: { drag: { x: false, y: false }, points: { size: 9 } },
      hooks: {
        draw: [(u: uPlot) => {
          drawMarks(u, card.data?.marks ?? []);
          if (!card.chart.points) drawEnds(u, card.data?.lines ?? []);
        }],
        setCursor: [(u: uPlot) => {
          showTip(u, card);
          showNow(card, u.cursor.idx);
        }],
        // A click on a name in the legend opens or closes that line; remember it for the next build.
        setSeries: [(_u: uPlot, sidx: number | null, o: uPlot.Series) => {
          const line = sidx === null ? undefined : card.data?.lines[sidx - 1];
          if (line && o.show !== undefined) card.shown.set(line.name, o.show);
        }],
      },
    };
    card.plot = new uPlot(options, toAligned(data), card.plotBox);
    card.lineKey = lineKeyOf(data);
    // uPlot opens and closes a line only on a click on its name; the whole chip (name and value) acts as one button here.
    card.plotBox.querySelectorAll<HTMLTableRowElement>('.u-legend .u-series').forEach((row, i) => {
      if (i === 0) return;
      row.classList.toggle('is-member', MEMBER_NAME.test(data.lines[i - 1]!.name));
      const name = row.querySelector('th');
      if (!name) return;
      // The line of a team shows the wide logo in place of the name.
      const team = TEAM_NAMES.findIndex((t) => t === data.lines[i - 1]!.name);
      const label = name.querySelector<HTMLElement>('.u-label');
      if (team >= 0 && label) {
        label.classList.add('team-wide');
        label.dataset.team = String(team);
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
    const charts = chartsInUse(model);
    waiting.hidden = charts.length > 0;
    for (const chart of charts) {
      let card = cards.get(chart.id);
      if (!card) cards.set(chart.id, (card = makeCard(chart)));
      const shown = !group || chart.group === group || (chart.id === 'seismic' && opts.group === undefined);
      card.figure.hidden = !shown;
      if (!shown) continue;
      const focus = opts.focus?.() ?? null;
      const raw = inChartUnit(chart, chartData(model, chart, from, to));
      // The mean of the team scores says nothing about who wins: the four teams stay as they are.
      const data = focus !== null ? onlyPlayer(raw, focus) : chart.id === 'scores' ? raw : withAverage(chart, raw);
      card.data = data;
      // With the players closed, one line is left: the title and the big number already name it.
      figureSolo(card.figure, data);
      card.members.hidden = !data.lines.some((l) => isSummaryLine(l.name)) || !data.lines.some((l) => isMemberLine(l.name));
      const hasValues = data.times.length > 0 && data.lines.length > 0;
      card.empty.hidden = hasValues;
      card.empty.textContent = focus !== null && raw.lines.length > 0 ? 'Bu oyuncunun bu grafikte değeri yok.' : 'Bu aralıkta değer yok.';
      card.plotBox.hidden = !hasValues;
      if (!hasValues) continue;
      const key = lineKeyOf(data);
      if (!card.plot || key !== card.lineKey) buildPlot(card, data);
      else card.plot.setData(toAligned(data), true);
      showNow(card, card.plot?.cursor.idx);
    }
    status.textContent = statusText();
  }

  function statusText(): string {
    const marks = model.allMarks();
    const quakes = marks.filter((m) => m.kind === 'quake').length;
    const changes = marks.length - quakes;
    return [changes > 0 ? `${changes} değişiklik` : '', quakes > 0 ? `${quakes} deprem` : ''].filter(Boolean).join(', ');
  }

  function schedule(): void {
    if (frame || model.version === drawnVersion || offScreen()) return;
    frame = requestAnimationFrame(render);
  }

  function redraw(): void {
    drawnVersion = -1;
    schedule();
  }

  const stop = opts.connection.subscribe((e) => {
    if (model.apply(e)) schedule();
  });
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
    refresh: redraw,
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

/** A row of buttons of which one is on: the time window and the group. */
function choice<T>(label: string, options: ReadonlyArray<readonly [string, T]>, start: T, onChoose: (value: T) => void): HTMLElement {
  const box = el('div', 'graphs-choice');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  for (const [text, value] of options) {
    const b = el('button', '', text);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(value === start));
    b.addEventListener('click', () => {
      for (const other of box.children) other.setAttribute('aria-pressed', String(other === b));
      onChoose(value);
    });
    box.append(b);
  }
  return box;
}

function toAligned(d: ChartData): uPlot.AlignedData {
  return [d.times.map((t) => t / 1000), ...d.values] as uPlot.AlignedData;
}

const timeFormat = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Seconds (uPlot's time) to "13:58:30". */
function clock(seconds: number): string {
  return timeFormat.format(seconds * 1000);
}

/** Seconds back from the newest value: "şimdi", "45 sn önce", "2 dk önce". */
function ago(seconds: number): string {
  if (seconds < 1) return 'şimdi';
  if (seconds < 60) return `${Math.round(seconds)} sn önce`;
  return `${(seconds / 60).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} dk önce`;
}

function figureSolo(figure: HTMLElement, data: ChartData): void {
  figure.classList.toggle('is-solo', data.lines.filter((l) => !isMemberLine(l.name)).length === 1);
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

const AXIS_COLOR = '#b9b2c9';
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
 * A small tick on the top edge for every group of changes, and a red line with a flag for an
 * earthquake. The names are in the tip under the pointer, so nothing is written over the lines.
 */
function drawMarks(u: uPlot, marks: readonly Mark[]): void {
  if (marks.length === 0) return;
  const { ctx } = u;
  const dpr = devicePixelRatio || 1;
  const { left, top, height } = u.bbox;
  ctx.save();
  for (const g of markGroups(u, marks)) {
    const quake = g.marks.some((m) => m.kind === 'quake');
    const x = Math.round(left + g.x * dpr);
    ctx.fillStyle = quake ? QUAKE_COLOR : CHANGE_COLOR;
    ctx.globalAlpha = quake ? 1 : 0.14;
    ctx.fillRect(x - dpr / 2, top, (quake ? 2 : 1) * dpr, height);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    if (quake) {
      ctx.moveTo(x, top - 12 * dpr);
      ctx.lineTo(x + 13 * dpr, top - 6 * dpr);
      ctx.lineTo(x, top);
    } else {
      ctx.moveTo(x - 4 * dpr, top - 8 * dpr);
      ctx.lineTo(x + 4 * dpr, top - 8 * dpr);
      ctx.lineTo(x, top - 1 * dpr);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** A dot on the newest value of every open line: where the game is now. */
function drawEnds(u: uPlot, lines: readonly { color: string }[]): void {
  const { ctx } = u;
  const dpr = devicePixelRatio || 1;
  const times = u.data[0];
  ctx.save();
  lines.forEach((line, i) => {
    if (!u.series[i + 1]?.show) return;
    const values = u.data[i + 1]!;
    let at = values.length - 1;
    while (at >= 0 && (values[at] === null || values[at] === undefined)) at--;
    if (at < 0) return;
    ctx.beginPath();
    ctx.arc(u.valToPos(times[at]!, 'x', true), u.valToPos(values[at]!, 'y', true), 5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = line.color;
    ctx.strokeStyle = SURFACE;
    ctx.lineWidth = 2 * dpr;
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();
}
