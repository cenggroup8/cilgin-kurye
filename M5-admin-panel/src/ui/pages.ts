import { playerName, playerNames } from './roster.ts';
import { formatNumber, formatTime, GROUP_LABELS, metricGroup, metricLabel, metricUnit } from './format.ts';
import { eventItem } from './eventItem.ts';
import { sparkline } from './sparkline.ts';
import { playerNet, whenChanged, type AdminStore, type MetricSeries, type PlayerNet } from './store.ts';
import { createTable } from './table.ts';
import { icon } from './icons.ts';
import type { AdminConnection } from '../comm/connection.ts';

/** Ready network conditions for one phone, the same for both directions (v2.1 6.5 network emulator). */
export const NET_PRESETS: ReadonlyArray<{ id: string; label: string; detail: string; delay: number; jitter: number; loss: number }> = [
  { id: 'clean', label: 'Temiz', detail: 'ek gecikme yok', delay: 0, jitter: 0, loss: 0 },
  { id: 'wifi', label: 'İyi Wi-Fi', detail: '20 ms, ±5 ms', delay: 20, jitter: 5, loss: 0 },
  { id: 'mobile', label: 'Mobil veri', detail: '80 ms, ±20 ms, %1 kayıp', delay: 80, jitter: 20, loss: 1 },
  { id: 'bad', label: 'Kötü bağlantı', detail: '200 ms, ±60 ms, %5 kayıp', delay: 200, jitter: 60, loss: 5 },
  { id: 'awful', label: 'Çok kötü', detail: '500 ms, ±150 ms, %15 kayıp', delay: 500, jitter: 150, loss: 15 },
];

/** Ready frame rate limits of a phone (`net.<p>.fps_limit`, 0 = no limit). */
export const FPS_PRESETS: ReadonlyArray<{ fps: number; label: string; detail: string }> = [
  { fps: 0, label: 'Sınırsız', detail: 'telefon ne kadar çizebilirse' },
  { fps: 60, label: '60 fps', detail: 'akıcı' },
  { fps: 30, label: '30 fps', detail: 'orta telefon' },
  { fps: 20, label: '20 fps', detail: 'zayıf telefon' },
  { fps: 10, label: '10 fps', detail: 'çok zayıf telefon' },
];

/** The six emulator parameters of one phone with the values of a preset. */
export function presetParams(player: number, preset: { delay: number; jitter: number; loss: number }): Array<{ name: string; value: number }> {
  return (['up', 'down'] as const).flatMap((dir) => [
    { name: `net.${player}.${dir}.delay_ms`, value: preset.delay },
    { name: `net.${player}.${dir}.jitter_ms`, value: preset.jitter },
    { name: `net.${player}.${dir}.loss_pct`, value: preset.loss },
  ]);
}

// Network, metrics, earthquake and event log pages. Each draws only while it is on screen,
// and only when its own data changed (see `whenChanged`).

const WAITING = 'Sunucudan ilk veriler bekleniyor…';

/**
 * The network page. A click on a player in the table chooses that player: the ready network
 * conditions go to that player and the graphs show only that player (`onFocus`). A second click,
 * or "Bütün oyuncular", goes back to everybody (graphs with the average).
 */
export function bindNetworkPage(store: AdminStore, root: HTMLElement, connection?: AdminConnection, onFocus?: (player: number | null) => void) {
  const kpis = root.querySelector<HTMLElement>('#net-kpis')!;
  const presets = root.querySelector<HTMLElement>('#net-presets');
  const focusBar = root.querySelector<HTMLElement>('#net-focus');
  const targets = [...root.querySelectorAll<HTMLElement>('[data-net-target]')];
  let focus: number | null = null;
  const focusName = () => (focus === null ? 'Bütün oyuncular' : playerName(playerNames(store.state), focus));
  function choose(player: number | null) {
    focus = player;
    table.refresh();
    showFocus();
    onFocus?.(focus);
  }
  function showFocus() {
    for (const t of targets) t.textContent = `· ${focusName()}`;
    if (!focusBar) return;
    const all = document.createElement('button');
    all.type = 'button';
    all.className = `ghost net-focus-all${focus === null ? ' is-on' : ''}`;
    all.textContent = 'Bütün oyuncular';
    all.addEventListener('click', () => choose(null));
    const hint = document.createElement('span');
    hint.className = 'muted';
    hint.textContent = focus === null
      ? 'Bir oyuncunun grafiklerini görmek ve ona ağ koşulu vermek için tablodan o oyuncuya tıklayın.'
      : `Seçili: ${focusName()}. Grafikler ve hazır koşullar bu oyuncu için.`;
    focusBar.replaceChildren(all, hint);
  }
  if (presets && connection) mountPresets(presets, connection, () => focus, focusName);
  const table = createTable<PlayerNet>({
    caption: 'Oyuncu başına ölçülen ağ değerleri',
    rowKey: (r) => String(r.player),
    empty: () => store.synced ? 'Henüz ölçüm yok. Telefonlar bağlanınca sunucu saniyede iki kez ping ölçer.' : WAITING,
    initialSort: 'player',
    onSelect: (r) => choose(focus === r.player ? null : r.player),
    isSelected: (r) => r.player === focus,
    columns: [
      { key: 'player', label: 'Oyuncu', width: '22%', text: (r) => playerName(playerNames(store.state), r.player), sort: (r) => r.player },
      { key: 'ping', label: 'Ping', numeric: true, width: '28%', text: (r) => formatNumber(r.pingMs, 'ms'), sort: (r) => r.pingMs,
        extra: (r) => { const s = store.metrics.get(`net.${r.player}.ping_ms`); return s ? sparkline(s.samples, `${playerName(playerNames(store.state), r.player)} ping eğilimi`) : undefined; } },
      { key: 'jitter', label: 'Jitter', numeric: true, width: '16%', text: (r) => formatNumber(r.jitterMs, 'ms'), sort: (r) => r.jitterMs },
      { key: 'loss', label: 'Kayıp', numeric: true, width: '16%', text: (r) => formatNumber(r.lossPct, '%'), sort: (r) => r.lossPct },
      { key: 'fps', label: 'Kare hızı', numeric: true, width: '18%', text: (r) => formatNumber(r.fps, 'fps'), sort: (r) => r.fps },
    ],
  });
  root.querySelector('#net-table')!.append(...table.element);
  const board = root.querySelector<HTMLElement>('#net-board')!;
  return {
    // The names are part of the key: a player who joins or is renamed redraws the table.
    render: whenChanged(() => `${store.versions.metrics}|${store.versions.board}|${store.synced}|${[...playerNames(store.state)].join(',')}`, () => {
      const rows = playerNet(store);
      table.setRows(rows);
      kpis.replaceChildren(...netTiles(store, rows));
      showFocus();
      const b = store.board;
      board.textContent = !b ? 'Tahta verisi bekleniyor.'
        : b.connected ? `Tahta bağlı. Gecikme ${formatNumber(store.value('board.delay_ms'), 'ms')}, kayıp ${formatNumber(store.value('board.loss_pct'), '%')}.`
        : 'Tahta bağlı değil.';
    }),
  };
}

export function bindMetricsPage(store: AdminStore, root: HTMLElement) {
  const search = root.querySelector<HTMLInputElement>('#metric-search')!;
  const group = root.querySelector<HTMLSelectElement>('#metric-group')!;
  const table = createTable<MetricSeries>({
    caption: 'Bütün metriklerin son değerleri',
    rowKey: (r) => r.name,
    empty: () => store.synced ? 'Henüz metrik gelmedi. Sunucu metrikleri saniyede iki kez gönderir.' : WAITING,
    initialSort: 'name',
    columns: [
      { key: 'name', label: 'Metrik', width: '30%', text: (r) => metricLabel(r.name) },
      { key: 'id', label: 'Ad', width: '24%', text: (r) => r.name },
      { key: 'value', label: 'Son değer', numeric: true, width: '30%', text: (r) => formatNumber(r.latest.value, metricUnit(r.name)), sort: (r) => r.latest.value,
        extra: (r) => sparkline(r.samples, `${metricLabel(r.name)} eğilimi`) },
      { key: 'time', label: 'Zaman', numeric: true, width: '16%', text: (r) => formatTime(r.latest.time), sort: (r) => r.latest.time },
    ],
  });
  root.querySelector('#metric-table')!.append(...table.element);
  search.addEventListener('input', () => table.setQuery(search.value));
  group.addEventListener('change', () => render(true));
  const known = new Set<string>();

  const render = whenChanged(() => `${store.versions.metrics}|${store.synced}`, () => {
    const all = [...store.metrics.values()];
    // The group list grows with the metrics that came; nothing is listed before it exists.
    let added = false;
    for (const s of all) {
      const g = metricGroup(s.name);
      if (!known.has(g)) { known.add(g); added = true; }
    }
    if (added) {
      const selected = group.value;
      group.replaceChildren(new Option('Bütün gruplar', ''), ...[...known].sort().map((g) => new Option(GROUP_LABELS[g] ?? g, g)));
      group.value = selected;
    }
    table.setRows(group.value ? all.filter((s) => metricGroup(s.name) === group.value) : all);
  });
  return { render };
}

export function bindQuakePage(store: AdminStore, root: HTMLElement) {
  const status = root.querySelector<HTMLElement>('#quake-board')!;
  const last = root.querySelector<HTMLElement>('#quake-last')!;
  const trend = root.querySelector<HTMLElement>('#quake-trend')!;
  return {
    render: whenChanged(() => `${store.versions.board}|${store.versions.metrics}`, () => {
      const b = store.board;
      status.textContent = !b ? 'Tahta verisi bekleniyor.'
        : b.connected ? 'Tahta bağlı: elle vuruş ve motorlar deprem başlatabilir.'
        : 'Tahta bağlı değil: deprem yalnızca buradan başlatılabilir.';
      status.dataset.tone = !b ? '' : b.connected ? 'good' : 'bad';
      last.textContent = b?.quake ? `Son deprem: büyüklük ${formatNumber(b.quake.mag)}, bölge ${b.quake.zone < 0 ? 'tüm tahta' : b.quake.zone}` : 'Bu oturumda deprem olmadı.';
      const accel = store.metrics.get('board.accel_g');
      const line = accel ? sparkline(accel.samples, 'Tahta ivmesi eğilimi') : undefined;
      trend.replaceChildren(...(line ? [line, document.createTextNode(`Son ölçüm ${formatNumber(accel!.latest.value, 'g')}`)] : [document.createTextNode('İvme ölçümü yok.')]));
    }),
  };
}

export function bindEventsPage(store: AdminStore, root: HTMLElement) {
  const search = root.querySelector<HTMLInputElement>('#event-search')!;
  const list = root.querySelector<HTMLOListElement>('#event-list')!;
  search.addEventListener('input', () => render(true));
  const render = whenChanged(() => `${store.versions.events}|${store.synced}`, () => {
    const q = search.value.trim().toLocaleLowerCase('tr');
    const lines = q ? store.events.filter((e) => e.message.toLocaleLowerCase('tr').includes(q)) : store.events;
    if (lines.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = !store.synced ? WAITING
        : store.events.length === 0 ? 'Henüz olay yok. Komutlar, tahta olayları ve maç akışı burada görünür.'
        : 'Aramaya uyan olay yok. Aramayı değiştirin ya da temizleyin.';
      list.replaceChildren(li);
      return;
    }
    list.replaceChildren(...lines.map(eventItem));
  });
  return { render };
}

function tile(title: string, value: string, detail: string, tone: string): HTMLElement {
  const card = document.createElement('article');
  card.className = `kpi tone-${tone}`;
  const head = document.createElement('div');
  head.className = 'kpi-head';
  const h = document.createElement('h3');
  h.textContent = title;
  head.append(icon('signal'), h);
  const v = document.createElement('p');
  v.className = 'kpi-value';
  v.textContent = value;
  const d = document.createElement('p');
  d.className = 'kpi-detail';
  d.textContent = detail;
  card.append(head, v, d);
  return card;
}

/** Summary of the measurements: mean and worst ping, jitter, loss, frame rate and the board link. */
function netTiles(store: AdminStore, rows: readonly PlayerNet[]): HTMLElement[] {
  const names = playerNames(store.state);
  const mean = (xs: Array<number | undefined>) => {
    const v = xs.filter((x): x is number => x !== undefined);
    return v.length > 0 ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
  };
  const pings = rows.filter((r) => r.pingMs !== undefined);
  const worst = pings.reduce<PlayerNet | undefined>((w, r) => (!w || r.pingMs! > w.pingMs! ? r : w), undefined);
  const ping = mean(rows.map((r) => r.pingMs));
  const tone = (ms: number | undefined) => (ms === undefined || ms < 60 ? 'cyan' : ms > 150 ? 'red' : 'amber');
  const board = store.board;
  return [
    tile('Ortalama ping', formatNumber(ping, 'ms'), `${pings.length} telefon ölçülüyor`, tone(ping)),
    tile('En yüksek ping', formatNumber(worst?.pingMs, 'ms'), worst ? playerName(names, worst.player) : 'Ölçüm yok', tone(worst?.pingMs)),
    tile('Ortalama jitter', formatNumber(mean(rows.map((r) => r.jitterMs)), 'ms'), 'Ping değerlerinin oynaklığı', 'blue'),
    tile('Paket kaybı', formatNumber(mean(rows.map((r) => r.lossPct)), '%'), rows.some((r) => r.lossPct !== undefined) ? 'Telefonların ortalaması' : 'Sunucu henüz kayıp ölçmüyor', 'purple'),
    tile('Kare hızı', formatNumber(mean(rows.map((r) => r.fps)), 'fps'), 'Telefonların ortalaması', 'green'),
    tile('Tahta bağlantısı', board?.connected ? formatNumber(store.value('board.delay_ms'), 'ms') : '—',
      !board ? 'Tahta verisi bekleniyor' : board.connected ? `Kayıp ${formatNumber(store.value('board.loss_pct'), '%')}` : 'Tahta bağlı değil', board?.connected ? 'cyan' : 'amber'),
  ];
}

/** One click gives the chosen phone (or every phone) a whole network condition: six parameters, both directions. */
function mountPresets(root: HTMLElement, connection: AdminConnection, focus: () => number | null, focusName: () => string) {
  const buttons = document.createElement('div');
  buttons.className = 'net-preset-buttons';
  const status = document.createElement('p');
  status.className = 'muted net-preset-status';
  status.setAttribute('role', 'status');

  async function apply(preset: (typeof NET_PRESETS)[number]) {
    const player = focus();
    const players = player === null ? [0, 1, 2, 3, 4, 5, 6, 7] : [player];
    const who = player === null ? 'bütün oyunculara' : `${focusName()} oyuncusuna`;
    status.textContent = `${preset.label} ${who} uygulanıyor…`;
    for (const b of buttons.querySelectorAll('button')) b.disabled = true;
    let failed = 0;
    for (const p of players) {
      for (const param of presetParams(p, preset)) {
        const result = await connection.command({ name: 'param_set', args: param });
        if (!result.ok) failed++;
      }
    }
    for (const b of buttons.querySelectorAll('button')) b.disabled = false;
    status.textContent = failed === 0
      ? `${preset.label} ${who} uygulandı (${preset.detail}). Ölçümler birkaç saniyede değişir.`
      : `${failed} değer gönderilemedi. Sunucu bağlantısını kontrol edin.`;
  }

  for (const preset of NET_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ghost net-preset net-preset-${preset.id}`;
    const strong = document.createElement('strong');
    strong.textContent = preset.label;
    const small = document.createElement('small');
    small.textContent = preset.detail;
    b.append(strong, small);
    b.addEventListener('click', () => void apply(preset));
    buttons.append(b);
  }

  // Frame rate limit of the phone: next to the network conditions, the same player choice.
  const fpsGroup = document.createElement('div');
  fpsGroup.className = 'net-preset-buttons net-fps-buttons';
  const fpsTitle = document.createElement('span');
  fpsTitle.className = 'net-preset-group';
  fpsTitle.textContent = 'Kare hızı sınırı';
  async function limit(preset: (typeof FPS_PRESETS)[number]) {
    const player = focus();
    const players = player === null ? [0, 1, 2, 3, 4, 5, 6, 7] : [player];
    const who = player === null ? 'bütün oyunculara' : `${focusName()} oyuncusuna`;
    status.textContent = `Kare hızı sınırı (${preset.label}) ${who} uygulanıyor…`;
    for (const b of root.querySelectorAll('button')) b.disabled = true;
    let failed = 0;
    for (const p of players) {
      const result = await connection.command({ name: 'param_set', args: { name: `net.${p}.fps_limit`, value: preset.fps } });
      if (!result.ok) failed++;
    }
    for (const b of root.querySelectorAll('button')) b.disabled = false;
    status.textContent = failed === 0
      ? `Kare hızı sınırı ${who}: ${preset.fps === 0 ? 'yok' : preset.label}. Telefonun kare hızı birkaç saniyede değişir.`
      : `${failed} değer gönderilemedi. Sunucu bağlantısını kontrol edin.`;
  }
  for (const preset of FPS_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ghost net-preset net-fps';
    const strong = document.createElement('strong');
    strong.textContent = preset.label;
    const small = document.createElement('small');
    small.textContent = preset.detail;
    b.append(strong, small);
    b.addEventListener('click', () => void limit(preset));
    fpsGroup.append(b);
  }
  const netTitle = document.createElement('span');
  netTitle.className = 'net-preset-group';
  netTitle.textContent = 'Ağ koşulu';
  const rows = document.createElement('div');
  rows.className = 'net-preset-rows';
  const netCol = document.createElement('div');
  netCol.append(netTitle, buttons);
  const fpsCol = document.createElement('div');
  fpsCol.append(fpsTitle, fpsGroup);
  rows.append(netCol, fpsCol);
  root.replaceChildren(rows, status);
}
