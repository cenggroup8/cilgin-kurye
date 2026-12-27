// Which metric goes in which graph (M5-4, #51), and the data of one graph for a time window.
// No DOM. The metric names are the ones of the fake server (#83) until M1-1 (#78) gives its
// final list; when they change, only the table below changes.

import { TEAM_NAMES as TEAMS, TEAM_TONES } from '../ui/format.ts';
import type { GraphModel, Mark, Point } from './model.ts';

export type ChartGroup = 'game' | 'net' | 'board';

export interface ChartDef {
  id: string;
  title: string;
  unit: string;
  group: ChartGroup;
  /** The name of the line for a metric name, or null when the metric is not in this graph. */
  line(name: string): string | null;
  /** Draw dots too: for values that come once per event (a delivery), not twice per second. */
  points?: boolean;
  /** Earthquake marks on this graph (the seismic graph). Change marks are on every graph. */
  quakes?: boolean;
  /** The value changes in jumps (a score, a count): drawn as steps, not as a curve. */
  steps?: boolean;
  /** The value axis goes from 0 to at least this, so small noise does not look like a drama. Without it the axis follows the data. */
  top?: number;
  /** The graph shows the value of the server times this (m/s to km/h). The CSV file keeps the value of the server. */
  scale?: number;
}

const TEAM_NAMES: readonly string[] = TEAMS;

const exact = (want: string, label: string) => (name: string) => (name === want ? label : null);
const player = (re: RegExp) => (name: string) => {
  const m = re.exec(name);
  return m ? `Oyuncu ${Number(m[1]) + 1}` : null;
};
const either = (...fs: Array<(n: string) => string | null>) => (name: string) => {
  for (const f of fs) {
    const r = f(name);
    if (r) return r;
  }
  return null;
};

export const CHARTS: readonly ChartDef[] = [
  { id: 'scores', title: 'Takım skorları', unit: 'puan', group: 'game', steps: true, top: 100,
    line: (n) => { const m = /^score\.(\d)$/.exec(n); return m ? TEAM_NAMES[Number(m[1])] ?? `Takım ${m[1]}` : null; } },
  { id: 'delivery-time', title: 'Teslimat süreleri', unit: 's', group: 'game', top: 60, points: true, line: exact('delivery.time_s', 'Süre') },
  { id: 'delivery-distance', title: 'Teslimat mesafeleri', unit: 'm', group: 'game', top: 500, points: true, line: exact('delivery.distance_m', 'Mesafe') },
  { id: 'speed', title: 'Motor hızları', unit: 'km/sa', scale: 3.6, group: 'game', top: 72,
    line: either(exact('speed.mean_mps', 'Ortalama'), player(/^speed\.(\d)(?:_mps)?$/)) },
  { id: 'falls', title: 'Düşmeler', unit: 'adet', group: 'game', steps: true, top: 5, line: either(exact('falls.total', 'Toplam'), player(/^falls\.(\d)$/)) },
  { id: 'traffic-speed', title: 'NPC trafiğinin ortalama hızı', unit: 'km/sa', scale: 3.6, group: 'game', top: 54, line: exact('traffic.npc_speed_mps', 'NPC hızı') },
  { id: 'traffic-count', title: 'NPC araç sayısı', unit: 'adet', group: 'game', steps: true, top: 20, line: exact('traffic.car_count', 'Araç') },
  { id: 'ping', title: 'Ping ve tahta gecikmesi', unit: 'ms', group: 'net', top: 60,
    line: either(player(/^net\.(\d)\.ping_ms$/), exact('board.delay_ms', 'Tahta')) },
  { id: 'jitter', title: 'Jitter', unit: 'ms', group: 'net', top: 20, line: player(/^net\.(\d)\.jitter_ms$/) },
  { id: 'loss', title: 'Paket kaybı', unit: '%', group: 'net', top: 10, line: either(player(/^net\.(\d)\.loss_pct$/), exact('board.loss_pct', 'Tahta')) },
  { id: 'fps', title: 'Kare hızı', unit: 'fps', group: 'net', top: 60, line: player(/^net\.(\d)\.fps$/) },
  { id: 'seismic', title: 'Sismik grafik (tahta sensörü)', unit: 'g', group: 'board', top: 2, quakes: true,
    line: (n) => (/^board\.(accel|sensor|seismic)/.test(n) ? 'İvme' : null) },
];

/** A graph for each first part of a name that no graph above takes ("Diğer: physics"). */
export function otherChart(name: string): ChartDef {
  const head = name.split('.')[0] ?? name;
  return { id: `other-${head}`, title: `Diğer: ${head}`, unit: '', group: head === 'net' ? 'net' : head === 'board' ? 'board' : 'game', line: (n) => (n.split('.')[0] === head ? n : null) };
}

/** The graph of a metric name, and its line name. */
export function chartOf(name: string): { chart: ChartDef; line: string } {
  for (const chart of CHARTS) {
    const line = chart.line(name);
    if (line) return { chart, line };
  }
  const chart = otherChart(name);
  return { chart, line: name };
}

export interface ChartLine { name: string; metric: string; color: string }

/** Data of one graph for a window: shared times and one value list per line (null: no value). */
export interface ChartData {
  lines: ChartLine[];
  /** Server time in ms. */
  times: number[];
  values: Array<Array<number | null>>;
  marks: Mark[];
}

/** One colour for each place of a player; the order is fixed, so a player keeps the colour. */
const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#e5484d'];
/** The main line of a graph: gold for the game, blue for the network, red for the board. */
const GROUP_COLORS: Record<ChartGroup, string> = { game: '#ffc21a', net: '#62ccff', board: '#ff6b5e' };

export function lineColor(chart: ChartDef, line: string): string {
  const team = TEAM_NAMES.indexOf(line);
  if (chart.id === 'scores' && team >= 0) return TEAM_TONES[team]!;
  if (line === 'Tahta') return '#fff4dc';
  const m = /^Oyuncu (\d+)$/.exec(line);
  return m ? PALETTE[(Number(m[1]) - 1) % PALETTE.length]! : GROUP_COLORS[chart.group];
}

/** Graphs that have at least one series now, in the order of `CHARTS`, then the others. */
export function chartsInUse(model: GraphModel): ChartDef[] {
  const used = new Map<string, ChartDef>();
  for (const name of model.names()) {
    const { chart } = chartOf(name);
    used.set(chart.id, chart);
  }
  const known = CHARTS.filter((c) => used.has(c.id));
  const others = [...used.values()].filter((c) => !CHARTS.includes(c)).sort((a, b) => a.id.localeCompare(b.id));
  return [...known, ...others];
}

function sortLines(a: string, b: string): number {
  const na = /^Oyuncu (\d+)$/.exec(a);
  const nb = /^Oyuncu (\d+)$/.exec(b);
  if (na && nb) return Number(na[1]) - Number(nb[1]);
  if (na) return -1;
  if (nb) return 1;
  const ta = TEAM_NAMES.indexOf(a);
  const tb = TEAM_NAMES.indexOf(b);
  if (ta >= 0 && tb >= 0) return ta - tb;
  return a.localeCompare(b, 'tr');
}

/**
 * The lines of one graph between `from` and `to` (server ms), on shared times.
 * Metrics come in batches with one time for all, so the times mostly line up; where a line
 * has no value at a time, it gets null and the graph joins over it.
 */
export function chartData(model: GraphModel, chart: ChartDef, from: number, to: number): ChartData {
  const found: Array<{ line: string; metric: string; pts: readonly Point[] }> = [];
  for (const metric of model.names()) {
    const c = chartOf(metric);
    if (c.chart.id === chart.id) found.push({ line: c.line, metric, pts: model.points(metric) });
  }
  found.sort((a, b) => sortLines(a.line, b.line));
  const timeSet = new Set<number>();
  const windows = found.map(({ pts }) => {
    const inWindow = pts.filter((p) => p.time >= from && p.time <= to);
    for (const p of inWindow) timeSet.add(p.time);
    return inWindow;
  });
  const times = [...timeSet].sort((a, b) => a - b);
  const index = new Map(times.map((t, i) => [t, i]));
  const values = windows.map((pts) => {
    const row: Array<number | null> = new Array(times.length).fill(null);
    for (const p of pts) row[index.get(p.time)!] = p.value;
    return row;
  });
  // On the seismic graph the earthquake's own mark says more than the "quake" command's line.
  const marks = model.allMarks().filter((m) => m.time >= from && m.time <= to &&
    (m.kind === 'change' ? !(chart.quakes && m.label === 'quake') : chart.quakes === true));
  return {
    lines: found.map((f, i) => ({
      name: f.line,
      metric: f.metric,
      // A graph of unknown metrics can have many lines: they get the colours in their order.
      color: chart.id.startsWith('other-') ? PALETTE[i % PALETTE.length]! : lineColor(chart, f.line),
    })),
    times,
    values,
    marks,
  };
}

/** The values in the unit of the graph. */
export function inChartUnit(chart: ChartDef, data: ChartData): ChartData {
  const { scale } = chart;
  if (scale === undefined) return data;
  return { ...data, values: data.values.map((row) => row.map((v) => (v === null ? null : v * scale))) };
}

/** Lines that stand for one player or one team (the ones an average is made of). */
export function isMemberLine(name: string): boolean {
  return /^Oyuncu \d+$/.test(name) || TEAM_NAMES.includes(name);
}

/** Lines that already sum up the others. */
export function isSummaryLine(name: string): boolean {
  return name === AVERAGE || name === 'Toplam';
}

export const AVERAGE = 'Ortalama';

/**
 * Adds an "Ortalama" line (the mean of the players or teams at each time) to a graph with two or
 * more of them, unless the server already sends one. Event graphs (dots) get none.
 */
export function withAverage(chart: ChartDef, data: ChartData): ChartData {
  if (chart.points || data.lines.some((l) => l.name === AVERAGE)) return data;
  const members = data.lines.map((l, i) => (isMemberLine(l.name) ? i : -1)).filter((i) => i >= 0);
  if (members.length < 2) return data;
  const mean = data.times.map((_, t) => {
    let sum = 0;
    let n = 0;
    for (const i of members) {
      const v = data.values[i]![t];
      if (v !== null && v !== undefined) { sum += v; n++; }
    }
    return n > 0 ? sum / n : null;
  });
  return {
    ...data,
    lines: [{ name: AVERAGE, metric: '', color: lineColor(chart, AVERAGE) }, ...data.lines],
    values: [mean, ...data.values],
  };
}

/** Only the line of one player (0-based place); empty when the graph has none for that player. */
export function onlyPlayer(data: ChartData, player: number): ChartData {
  const want = `Oyuncu ${player + 1}`;
  const keep = data.lines.map((l, i) => (l.name === want ? i : -1)).filter((i) => i >= 0);
  return { ...data, lines: keep.map((i) => data.lines[i]!), values: keep.map((i) => data.values[i]!) };
}

/** Shown when the graph opens: the summary lines; players and teams only when there is no summary. */
export function shownAtStart(data: ChartData, line: string): boolean {
  if (!isMemberLine(line)) return true;
  return !data.lines.some((l) => isSummaryLine(l.name));
}

/**
 * The point for the tip: at the time `at`, or the nearest earlier or later time where the line has a value,
 * on the open line that is nearest to the pointer (`distance` of a value, in pixels).
 */
export function nearestPoint(
  values: ChartData['values'], at: number, isOpen: (line: number) => boolean, distance: (value: number) => number,
): { line: number; at: number; value: number } | null {
  let best: { line: number; at: number; value: number } | null = null;
  values.forEach((row, line) => {
    if (!isOpen(line)) return;
    for (let step = 0; step < row.length; step++) {
      const i = [at - step, at + step].find((k) => row[k] !== null && row[k] !== undefined);
      if (i === undefined) continue;
      const value = row[i]!;
      if (!best || distance(value) < distance(best.value)) best = { line, at: i, value };
      return;
    }
  });
  return best;
}
