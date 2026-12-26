import { eventItem } from './eventItem.ts';
import { roster } from './roster.ts';
import { formatNumber, TEAM_NAMES, TEAM_TONES } from './format.ts';
import { teamLogo, teamWord } from './teamBadge.ts';
import { obstacleAppearance } from '../map/obstacle-appearance.ts';
import { icon, type IconName } from './icons.ts';
import { areaSparkline } from './sparkline.ts';
import type { TeamQueue } from '../comm/protocol.ts';
import { average, averageSeries, couriers, playerNet, teamRows, whenChanged, type AdminStore } from './store.ts';

// The dashboard of the command center: the team scores, telemetry cards, the couriers,
// the ping of every phone, the earthquake card and the newest events. Every number comes
// from the server; a value that has not come yet is a dash, and a trend line is drawn only
// when there are real samples behind it.

const DOTS = 30;
const EQ_SEGMENTS = 12;
const PING_GOOD_BELOW_MS = 60;
const PING_WARN_MAX_MS = 150;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** How many of the dots of each team are lit: the leader fills the meter. */
export function litDots(scores: readonly (number | undefined)[], dots = DOTS): number[] {
  const best = Math.max(0, ...scores.map((s) => s ?? 0));
  return scores.map((s) => (best <= 0 || !s || s <= 0 ? 0 : Math.max(1, Math.round((s / best) * dots))));
}

/** Lit segments of each equaliser bar: the ping against a scale of at least 150 ms. */
export function eqSegments(pings: readonly (number | undefined)[], segments = EQ_SEGMENTS): number[] {
  const top = Math.max(PING_WARN_MAX_MS, ...pings.map((p) => p ?? 0));
  return pings.map((p) => (p === undefined || p <= 0 ? 0 : Math.max(1, Math.min(segments, Math.round((p / top) * segments)))));
}

export function bindDashboard(store: AdminStore, root: HTMLElement) {
  const strip = root.querySelector<HTMLElement>('#match-strip')!;
  const kpis = root.querySelector<HTMLElement>('#kpi-tiles')!;
  const entity = root.querySelector<HTMLElement>('#entity-status')!;
  const eq = root.querySelector<HTMLElement>('#net-eq')!;
  const quake = root.querySelector<HTMLElement>('#quake-alert')!;
  const recent = root.querySelector<HTMLOListElement>('#recent-events')!;
  const eventCount = root.querySelector<HTMLElement>('#event-count')!;

  // The match clock and current phase live in the command bar.
  const teams = el('ol', 'teams');
  const meters: Array<{ score: HTMLElement; meta: HTMLElement; names: HTMLElement; dots: HTMLElement[]; queue: HTMLElement }> = [];
  TEAM_NAMES.forEach((name, team) => {
    const li = el('li', 'team');
    li.style.setProperty('--team', TEAM_TONES[team]!);
    const head = el('div', 'team-head');
    const label = el('span', 'team-name');
    label.append(teamLogo(team), teamWord(team));
    const score = el('span', 'team-score', '—');
    head.append(label, score);
    const meter = el('div', 'led-meter');
    meter.setAttribute('aria-hidden', 'true');
    const dots = Array.from({ length: DOTS }, () => meter.appendChild(el('span', 'led')));
    const meta = el('p', 'team-meta', '');
    const names = el('ul', 'team-names');
    names.setAttribute('aria-label', `${name} takımının oyuncuları`);
    const queue = el('div', 'team-queue');
    li.append(head, meter, meta, queue, names);
    teams.append(li);
    meters.push({ score, meta, names, dots, queue });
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
    const lit = litDots(rows.map((r) => r.score));
    rows.forEach((row, i) => {
      const m = meters[i]!;
      m.score.textContent = formatNumber(row.score);
      m.meta.textContent = row.players === 0 ? 'Oyuncu yok'
        : `${row.players} oyuncu${row.fallen > 0 ? `, ${row.fallen} düşmüş` : ''}`;
      m.dots.forEach((d, k) => d.classList.toggle('on', k < lit[i]!));
      m.names.replaceChildren(...row.members.map((p) => {
        const item = el('li', `team-player${p.connected ? '' : ' is-lost'}${p.fallen ? ' is-down' : ''}`);
        item.append(el('span', 'player-name', p.name));
        if (p.bot) item.append(el('span', 'player-tag', 'bot'));
        else if (!p.connected) item.append(el('span', 'player-tag', 'koptu'));
        else if (p.fallen) item.append(el('span', 'player-tag', 'düştü'));
        return item;
      }));
      renderQueue(m.queue, queues.find((q) => q.team === i), TEAM_NAMES[i] ?? '');
    });
  }

  // The package queue of a team: one box for every place, full boxes are waiting packages.
  function renderQueue(box: HTMLElement, q: TeamQueue | undefined, team: string) {
    if (!q) {
      box.replaceChildren(el('p', 'queue-line muted', 'Paket kuyruğu oyun başlayınca görünür'));
      return;
    }
    const state = q.waiting === 0 ? 'empty' : q.waiting >= q.size ? 'full' : 'ok';
    box.dataset.state = state;
    const slots = el('div', 'queue-slots');
    slots.setAttribute('role', 'img');
    slots.setAttribute('aria-label', `${team} kuyruğu: ${q.size} yerden ${q.waiting} paket bekliyor`);
    for (let k = 0; k < q.size; k++) slots.append(el('span', `queue-slot${k < q.waiting ? ' on' : ''}`));
    const count = el('span', 'queue-count', `${q.waiting}/${q.size}`);
    const head = el('div', 'queue-head');
    head.append(el('span', 'queue-label', 'Kuyruk'), count);
    const note = state === 'full' ? 'Kuyruk dolu: gelen paket kaçar'
      : state === 'empty' ? `Kuyruk boş: kuryeler ${q.nextInSeconds} sn bekler`
      : `Yeni paket: ${q.nextInSeconds} sn`;
    const line = el('p', 'queue-line', note);
    const tally = el('p', 'queue-line muted', `Teslim ${q.delivered} / ${q.total}${q.missed > 0 ? ` · kaçan ${q.missed}` : ''}`);
    box.replaceChildren(head, slots, line, tally);
  }

  // ── Telemetry cards ──
  function kpi(opts: {
    title: string; iconName: IconName; value: string; detail: string;
    tone: 'blue' | 'cyan' | 'green' | 'amber' | 'red' | 'purple'; extra?: Node;
  }) {
    const card = el('article', `kpi tone-${opts.tone}`);
    const head = el('div', 'kpi-head');
    head.append(icon(opts.iconName), el('h3', undefined, opts.title));
    card.append(head, el('p', 'kpi-value', opts.value), el('p', 'kpi-detail', opts.detail));
    if (opts.extra) card.append(opts.extra);
    return card;
  }

  function bar(part: number, whole: number, label: string): HTMLElement {
    const track = el('div', 'kpi-bar');
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', label);
    const fill = el('span');
    fill.style.width = `${whole > 0 ? (part / whole) * 100 : 0}%`;
    track.append(fill);
    return track;
  }

  function renderKpis() {
    const c = couriers(store);
    const net = playerNet(store);
    const ping = average(net.map((n) => n.pingMs));
    const pingTrend = areaSparkline(averageSeries(store, /^net\.\d+\.ping_ms$/), 'Ortalama telefon gecikmesi eğilimi');
    const npcSpeed = store.metrics.get('traffic.npc_speed_mps');
    const board = store.board;
    const delay = store.metrics.get('board.delay_ms');
    kpis.replaceChildren(
      kpi({
        title: 'Yoldaki kuryeler', iconName: 'courier', tone: c && c.fallen > 0 ? 'amber' : 'green',
        value: c ? `${c.riding} / ${c.total}` : '—',
        detail: c ? (c.fallen > 0 ? `${c.fallen} kurye cezada` : 'Cezada kurye yok') : 'Durum bekleniyor',
        extra: c && c.total > 0 ? bar(c.riding, c.total, `${c.total} kuryeden ${c.riding} yolda`) : undefined,
      }),
      kpi({
        title: 'Ortalama gecikme', iconName: 'signal',
        tone: ping === undefined || ping < PING_GOOD_BELOW_MS ? 'cyan' : ping > PING_WARN_MAX_MS ? 'red' : 'amber',
        value: formatNumber(ping, 'ms'),
        detail: net.length > 0 ? `${net.length} telefon ölçülüyor` : 'Ölçüm yok',
        extra: pingTrend,
      }),
      kpi({
        title: 'NPC trafiği', iconName: 'traffic', tone: 'blue',
        value: store.state ? `${store.state.npcCars.length} araç` : '—',
        detail: `Ortalama hız ${formatNumber(npcSpeed && npcSpeed.latest.value * 3.6, 'km/sa')}`,
        extra: npcSpeed ? areaSparkline(npcSpeed.samples, 'NPC ortalama hızı eğilimi') : undefined,
      }),
      kpi({
        title: 'LED tahta', iconName: 'board', tone: !board ? 'cyan' : board.connected ? 'green' : 'red',
        value: !board ? '—' : board.connected ? 'Bağlı' : 'Bağlı değil',
        detail: board?.connected ? `Gecikme ${formatNumber(delay?.latest.value, 'ms')}` : board ? 'Durum raporu gelmiyor' : 'Tahta verisi bekleniyor',
        extra: board?.connected && delay ? areaSparkline(delay.samples, 'Tahta gecikmesi eğilimi') : undefined,
      }),
    );
  }

  // ── Couriers and things on the roads ──
  function statusRow(tone: string, label: string, value: string) {
    const li = el('li', `status-row tone-${tone}`);
    li.append(el('span', 'dot'), el('span', 'status-label', label), el('span', 'status-value', value));
    return li;
  }

  function renderEntity() {
    const c = couriers(store);
    const list = el('ul', 'status-list');
    list.append(
      statusRow('green', 'Yolda', c ? String(c.riding) : '—'),
      statusRow('red', 'Düşmüş, cezada', c ? String(c.fallen) : '—'),
      statusRow('purple', 'Açık teslimat noktası', c ? String(c.points) : '—'),
      statusRow('amber', 'Yoldaki engel', c ? String([...c.obstacles.values()].reduce((a, b) => a + b, 0)) : '—'),
    );
    const parts: Node[] = [list];
    if (c && c.obstacles.size > 0) {
      const chips = el('p', 'chips');
      for (const [type, n] of c.obstacles) {
        const { label, icon } = obstacleAppearance(type);
        const glyph = el('span', 'map-tool-icon', icon);
        glyph.setAttribute('aria-hidden', 'true');
        const chip = el('span', 'chip obstacle-chip');
        chip.append(glyph, `${label}: ${n}`);
        chips.append(chip);
      }
      parts.push(chips);
    }
    entity.replaceChildren(...parts);
  }

  // ── Round-trip latency by player ──
  const eqIntro = el('p', 'eq-intro', 'Telefon ile sunucu arasındaki gidiş-dönüş süresi.');
  const eqScale = el('ul', 'eq-scale');
  eqScale.setAttribute('aria-label', 'Gecikme aralıkları');
  ([
    ['good', `İyi <${PING_GOOD_BELOW_MS} ms`],
    ['warn', `Orta ${PING_GOOD_BELOW_MS}–${PING_WARN_MAX_MS} ms`],
    ['bad', `Yüksek >${PING_WARN_MAX_MS} ms`],
  ] as const).forEach(([level, label]) => {
    const item = el('li', undefined, label);
    item.dataset.level = level;
    eqScale.append(item);
  });

  function renderEq() {
    const net = playerNet(store);
    if (net.length === 0) {
      eq.replaceChildren(el('p', 'empty', store.synced
        ? 'Telefonlar bağlanınca gecikme burada görünür.' : 'Sunucudan ilk veriler bekleniyor…'));
      return;
    }
    const lit = eqSegments(net.map((n) => n.pingMs));
    const names = new Map(roster(store.state).map((p) => [p.id, p.name]));
    const bars = el('ol', 'eq');
    net.forEach((n, i) => {
      const li = el('li', 'eq-bar');
      const ping = n.pingMs;
      if (ping !== undefined) li.dataset.level = ping < PING_GOOD_BELOW_MS ? 'good' : ping <= PING_WARN_MAX_MS ? 'warn' : 'bad';
      const who = names.get(n.player);
      const label = el('span', 'eq-label', who ?? `O${n.player + 1}`);
      label.setAttribute('aria-hidden', 'true');
      const playerName = el('span', 'visually-hidden', who ?? `Oyuncu ${n.player + 1}`);
      const meter = el('div', 'eq-meter');
      meter.setAttribute('aria-hidden', 'true');
      for (let k = 0; k < EQ_SEGMENTS; k++) meter.append(el('span', k < lit[i]! ? 'seg on' : 'seg'));
      li.append(label, playerName, el('span', 'eq-value', formatNumber(ping, 'ms')), meter);
      bars.append(li);
    });
    eq.replaceChildren(eqIntro, bars, eqScale);
  }

  // ── Earthquake card ──
  const quakeState = el('p', 'quake-state');
  const quakeLast = el('p', 'quake-detail');
  const quakeBoard = el('p', 'quake-detail');
  quake.querySelector('.quake-body')!.replaceChildren(quakeState, quakeLast, quakeBoard);
  const setText = (e: HTMLElement, text: string) => { if (e.textContent !== text) e.textContent = text; };

  function renderQuake() {
    const phaseNow = store.state?.phase;
    const canStart = phaseNow === 'playing' || phaseNow === 'paused';
    const b = store.board;
    const last = b?.quake;
    setText(quakeState, store.status !== 'connected' ? 'Sunucu bağlantısı bekleniyor.'
      : canStart ? '' : 'Oyun sürerken ya da duraklatılmışken başlatılabilir.');
    setText(quakeLast, last
      ? `Son deprem: büyüklük ${formatNumber(last.mag)}, ${last.zone < 0 ? 'tüm tahta' : `bölge ${last.zone}`}`
      : 'Bu oturumda deprem olmadı.');
    setText(quakeBoard, !b ? 'Tahta verisi bekleniyor.' : b.connected ? 'Tahta bağlı: elle vuruş da deprem başlatır.' : 'Tahta bağlı değil.');
  }

  function renderRecent() {
    eventCount.textContent = store.events.length > 0 ? `${store.events.length} olay` : '';
    const lines = store.events.slice(0, 6);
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
  const drawEntity = whenChanged(counts, renderEntity);
  const drawEq = whenChanged(() => `${v.metrics}|${store.synced}|${roster(store.state).map((p) => p.name).join(',')}`, renderEq);
  const drawRecent = whenChanged(() => `${v.events}|${store.synced}`, renderRecent);

  return {
    render() {
      renderStrip(); // only text and lit segments change, no elements are rebuilt
      drawKpis();
      drawEntity();
      drawEq();
      renderQuake();
      drawRecent();
    },
  };
}
