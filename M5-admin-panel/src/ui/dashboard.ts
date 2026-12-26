import { eventItem } from './eventItem.ts';
import { playerColors, roster } from './roster.ts';
import { formatNumber, TEAM_NAMES, TEAM_TONES } from './format.ts';
import { toShown } from '../params/paramModel.ts';
import { obstacleAppearance } from '../map/obstacle-appearance.ts';
import { icon, type IconName } from './icons.ts';
import type { TeamQueue } from '../comm/protocol.ts';
import { average, couriers, PING_MEAN_MS, playerNet, teamRows, whenChanged, type AdminStore } from './store.ts';

// The dashboard: the podium of the four teams (as on the end screen of the phones), one strip of
// numbers, the ping of every phone, the earthquake card and the newest events. Every number comes
// from the server; a value that has not come yet is a dash.

const PING_GOOD_BELOW_MS = 60;
const PING_WARN_MAX_MS = 150;
/** A ping has to be this far past a limit before its bar changes colour. */
const PING_LEVEL_GAP_MS = 8;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Height of each column of the podium in percent of the leader. A team with points is never flat. */
export function podiumHeights(scores: readonly (number | undefined)[]): number[] {
  const best = Math.max(0, ...scores.map((s) => s ?? 0));
  return scores.map((s) => (!s || s <= 0 ? 0 : Math.max(1, Math.round((s / best) * 100))));
}

/** Length of each ping bar in percent of a scale of at least 150 ms. */
export function pingBars(pings: readonly (number | undefined)[]): number[] {
  const top = Math.max(PING_WARN_MAX_MS, ...pings.map((p) => p ?? 0));
  return pings.map((p) => (!p || p <= 0 ? 0 : Math.max(1, Math.round((p / top) * 100))));
}

type PingLevel = 'good' | 'warn' | 'bad';

/** Colour of a ping. Next to a limit it keeps the colour it had (`before`), so it does not blink. */
export function pingLevel(ping: number, before?: PingLevel): PingLevel {
  const at = (ms: number): PingLevel => (ms < PING_GOOD_BELOW_MS ? 'good' : ms <= PING_WARN_MAX_MS ? 'warn' : 'bad');
  if (before && (at(ping - PING_LEVEL_GAP_MS) === before || at(ping + PING_LEVEL_GAP_MS) === before)) return before;
  return at(ping);
}

export function bindDashboard(store: AdminStore, root: HTMLElement) {
  const strip = root.querySelector<HTMLElement>('#match-strip')!;
  const kpis = root.querySelector<HTMLElement>('#kpi-tiles')!;
  const eq = root.querySelector<HTMLElement>('#net-eq')!;
  const eqMean = root.querySelector<HTMLElement>('#net-mean')!;
  const quake = root.querySelector<HTMLElement>('#quake-alert')!;
  const recent = root.querySelector<HTMLOListElement>('#recent-events')!;
  const eventCount = root.querySelector<HTMLElement>('#event-count')!;

  const setText = (e: HTMLElement, text: string) => { if (e.textContent !== text) e.textContent = text; };

  // The match clock and current phase live in the command bar.
  const teams = el('ol', 'podium');
  const columns = TEAM_NAMES.map((name, team) => {
    const li = el('li', 'podium-team');
    li.dataset.team = String(team);
    li.style.setProperty('--team', TEAM_TONES[team]!);
    const score = el('span', 'podium-score', '—');
    const column = el('div', 'podium-column');
    const label = el('span', 'podium-name team-logo'); // the square logo: the column is too narrow for a large wide one
    label.dataset.team = String(team);
    label.setAttribute('role', 'img');
    label.setAttribute('aria-label', name);
    column.append(el('span', 'podium-crown'), label, score);
    const space = el('div', 'podium-space');
    space.append(column);
    const queue = el('div', 'team-queue');
    const names = el('ul', 'team-names');
    names.setAttribute('aria-label', `${name} takımının oyuncuları`);
    li.append(space, queue, names);
    teams.append(li);
    return { li, column, score, queue, names };
  });
  strip.append(teams);

  let stripKey = '';
  function renderStrip() {
    const rows = teamRows(store);
    // A state comes 10 times per second; the scores change a few times a minute.
    const queues = store.state?.queues ?? [];
    const key = rows.map((r) => `${r.score}/${r.players}/${r.fallen}/${r.members.map((p) => `${p.id}:${p.name}:${p.bot}:${p.connected}:${p.fallen}`).join(',')}`).join('|')
      + JSON.stringify(queues);
    if (key === stripKey) return;
    stripKey = key;
    const colors = playerColors(rows.flatMap((r) => r.members));
    const heights = podiumHeights(rows.map((r) => r.score));
    rows.forEach((row, i) => {
      const m = columns[i]!;
      m.score.textContent = formatNumber(row.score);
      m.score.dataset.digits = String(m.score.textContent.length);
      m.column.style.setProperty('--share', String(heights[i]! / 100));
      m.li.dataset.leader = String(heights[i] === 100);
      m.names.replaceChildren(...row.members.map((p) => {
        const item = el('li', `team-player${p.connected ? '' : ' is-lost'}`);
        const name = el('span', 'player-name', p.name);
        name.title = p.name;
        const dot = el('span', 'player-dot'); // the colour of this player on the map
        dot.style.background = colors.get(p.id)!;
        dot.setAttribute('aria-hidden', 'true');
        item.append(dot, name);
        if (p.bot) item.append(el('span', 'player-tag', 'bot'));
        else if (!p.connected) item.append(el('span', 'player-tag', 'koptu'));
        else if (p.fallen) item.append(el('span', 'player-tag', 'düştü'));
        return item;
      }));
      renderQueue(m.queue, queues.find((q) => q.team === i), TEAM_NAMES[i] ?? '');
    });
  }

  // The package queue of a team: one place for every box, full boxes are waiting packages.
  function renderQueue(box: HTMLElement, q: TeamQueue | undefined, team: string) {
    if (!q) {
      box.replaceChildren();
      return;
    }
    const state = q.waiting === 0 ? 'empty' : q.waiting >= q.size ? 'full' : 'ok';
    box.dataset.state = state;
    const slots = el('div', 'queue-slots');
    slots.setAttribute('role', 'img');
    slots.setAttribute('aria-label', `${team} kuyruğu: ${q.size} yerden ${q.waiting} paket bekliyor`);
    for (let k = 0; k < q.size; k++) slots.append(el('span', `queue-slot${k < q.waiting ? ' on' : ''}`));
    const line = el('p', 'queue-line', state === 'full' ? 'Kuyruk dolu' : state === 'empty' ? `Boş, ${q.nextInSeconds} sn` : `Yeni: ${q.nextInSeconds} sn`);
    line.title = state === 'full' ? 'Kuyruk dolu: gelen paket kaçar'
      : state === 'empty' ? `Kuyruk boş: kuryeler ${q.nextInSeconds} sn bekler`
      : `Yeni paket: ${q.nextInSeconds} sn`;
    const tally = el('p', 'queue-line muted', `${q.delivered}/${q.total} teslim`);
    box.replaceChildren(slots, line, tally);
    if (q.missed > 0) box.append(el('p', 'queue-line muted', `${q.missed} kaçan`));
  }

  // ── The strip of numbers ──
  function kpi(iconName: IconName, title: string, value: string, detail: string, tone = '') {
    const cell = el('article', 'kpi');
    if (tone) cell.dataset.tone = tone;
    const number = el('p', 'kpi-value');
    number.append(icon(iconName), value);
    cell.append(el('h3', undefined, title), number, el('p', 'kpi-detail', detail));
    return cell;
  }

  function renderKpis() {
    const c = couriers(store);
    const obstacles = [...(c?.obstacles ?? [])];
    const board = store.board;
    const delay = store.value('board.delay_ms');
    const speed = store.value('traffic.npc_speed_mps');
    kpis.replaceChildren(
      kpi('courier', 'Yoldaki kurye', c ? `${c.riding}/${c.total}` : '—', !c ? 'Bekleniyor' : c.fallen > 0 ? `${c.fallen} cezada` : 'Cezada yok', c && c.fallen > 0 ? 'warn' : ''),
      kpi('package', 'Teslimat noktası', c ? String(c.points) : '—', 'Şu an açık'),
      kpi('obstacle', 'Yoldaki engel', c ? String(obstacles.reduce((sum, [, n]) => sum + n, 0)) : '—',
        // One line only: a second one would move the page while the match runs.
        obstacles.length === 0 ? 'Yollar açık' : obstacles.length > 1 ? `${obstacles.length} farklı tür` : obstacleAppearance(obstacles[0]![0]).label),
      kpi('traffic', 'Trafikteki araç', store.state ? String(store.state.npcCars.length) : '—', `Ort. ${speed === undefined ? '—' : Math.round(toShown('traffic.npc_speed_mps', speed))} km/sa`),
      kpi('board', 'LED tahta', !board ? '—' : board.connected ? `${formatNumber(delay && Math.round(delay))} ms` : 'Yok',
        !board ? 'Bekleniyor' : board.connected ? 'Bağlı, gecikme' : 'Bağlı değil', board && !board.connected ? 'bad' : ''),
    );
  }

  // ── Round-trip latency by player ──
  // The rows stay in the page and only their values change, so a bar slides to its new length.
  const eqList = el('ol', 'eq');
  const eqRows = new Map<number, { li: HTMLLIElement; label: HTMLElement; value: HTMLElement; level?: PingLevel }>();

  function eqRow(player: number) {
    let row = eqRows.get(player);
    if (!row) {
      row = { li: el('li', 'eq-bar'), label: el('span', 'eq-label'), value: el('span', 'eq-value') };
      row.li.append(row.label, row.value, el('span', 'eq-meter'));
      eqRows.set(player, row);
    }
    return row;
  }

  function renderEq() {
    const net = playerNet(store);
    if (net.length === 0) {
      eqMean.textContent = '';
      eq.replaceChildren(el('p', 'empty', store.synced
        ? 'Telefonlar bağlanınca gecikme burada görünür.' : 'Sunucudan ilk veriler bekleniyor…'));
      return;
    }
    const mean = average(net.map((n) => n.pingMs));
    eqMean.textContent = `Son ${PING_MEAN_MS / 1000} saniye, ortalama ${formatNumber(mean && Math.round(mean), 'ms')}`;
    const bars = pingBars(net.map((n) => n.pingMs));
    const names = new Map(roster(store.state).map((p) => [p.id, p.name]));
    net.forEach((n, i) => {
      const row = eqRow(n.player);
      row.level = n.pingMs === undefined ? undefined : pingLevel(n.pingMs, row.level);
      if (row.level) row.li.dataset.level = row.level;
      else delete row.li.dataset.level;
      row.li.style.setProperty('--fill', `${bars[i]}%`);
      setText(row.label, names.get(n.player) ?? `Oyuncu ${n.player + 1}`);
      setText(row.value, formatNumber(n.pingMs && Math.round(n.pingMs), 'ms'));
      if (eqList.children[i] !== row.li) eqList.insertBefore(row.li, eqList.children[i] ?? null);
    });
    while (eqList.children.length > net.length) eqList.lastElementChild!.remove();
    if (eqList.parentElement !== eq) eq.replaceChildren(eqList);
  }

  // ── Earthquake card ──
  const quakeState = el('p', 'quake-state');
  const quakeLast = el('p', 'quake-detail');
  quake.querySelector('.quake-body')!.replaceChildren(quakeState, quakeLast);

  function renderQuake() {
    const phaseNow = store.state?.phase;
    const canStart = phaseNow === 'playing' || phaseNow === 'paused';
    const last = store.board?.quake;
    setText(quakeState, store.status !== 'connected' ? 'Sunucu bağlantısı bekleniyor.'
      : canStart ? '' : 'Oyun sürerken ya da duraklatılmışken başlatılabilir.');
    setText(quakeLast, last
      ? `Son deprem: büyüklük ${formatNumber(last.mag)}, ${last.zone < 0 ? 'tüm tahta' : `bölge ${last.zone}`}`
      : 'Bu oturumda deprem olmadı.');
  }

  function renderRecent() {
    eventCount.textContent = store.events.length > 0 ? `${store.events.length} olay` : '';
    const lines = store.events.slice(0, 5);
    if (lines.length === 0) {
      recent.replaceChildren(el('li', 'empty', store.synced
        ? 'Henüz olay yok. Maç başlayınca komutlar ve tahta olayları burada görünür.' : 'Sunucudan ilk veriler bekleniyor…'));
      return;
    }
    recent.replaceChildren(...lines.map(eventItem));
  }

  // Each part redraws only when its own data changed: a state comes 10 times per second,
  // metrics twice, events now and then. Counts from the state are part of the key, so the
  // cards follow a fall or a new obstacle at once without being rebuilt for every move.
  const v = store.versions;
  const counts = () => {
    const c = couriers(store);
    return c ? `${c.total}/${c.riding}/${c.points}/${[...c.obstacles].join(',')}/${store.state!.npcCars.length}` : '-';
  };
  const drawKpis = whenChanged(() => `${v.metrics}|${v.board}|${v.status}|${counts()}`, renderKpis);
  const drawEq = whenChanged(() => `${v.metrics}|${store.synced}|${roster(store.state).map((p) => p.name).join(',')}`, renderEq);
  const drawRecent = whenChanged(() => `${v.events}|${store.synced}`, renderRecent);

  return {
    render() {
      renderStrip(); // only when a score, a queue or a player changed
      drawKpis();
      drawEq();
      renderQuake();
      drawRecent();
    },
  };
}
