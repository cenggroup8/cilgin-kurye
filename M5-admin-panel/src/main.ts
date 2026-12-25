import './admin.css';
import { AdminConnection } from './comm/connection.ts';
import { mountGraphs } from './graphs/index.ts';
import { initMapManager } from './map/map-manager.ts';
import { bindParams, isNetworkParam } from './params/paramManager.ts';
import { serverError } from './params/paramModel.ts';
import { bindTopbar, commandLabel } from './topbar/topbar.ts';
import { confirmAction } from './ui/confirm.ts';
import { bindDashboard } from './ui/dashboard.ts';
import { bindJoinToasts } from './ui/joinToasts.ts';
import { playerNames } from './ui/roster.ts';
import { formatTime, markLabel } from './ui/format.ts';
import { bindHitSensor } from './ui/hitSensor.ts';
import { bindTeamSize } from './ui/teamSize.ts';
import { mountPageIcons } from './ui/icons.ts';
import { bindEventsPage, bindMetricsPage, bindNetworkPage, bindQuakePage } from './ui/pages.ts';
import { askPin, takePin } from './ui/pin.ts';
import { bindQuakePreview } from './ui/quakePreview.ts';
import { bindQuickControls } from './ui/quickControls.ts';
import { startRouter, type Page } from './ui/router.ts';
import { AdminStore } from './ui/store.ts';

// The admin page: one connection (M5-1), one store, and the pages that read the store.
// M5-1 top bar and earthquake form, M5-2 parameter forms and M5-3 map keep their own code;
// this file only puts them on the pages.

mountPageIcons();

// Before the router reads the "#": the link of the server's terminal brings the PIN there.
const pin = takePin();
const connection = new AdminConnection(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/admin`, pin);
let pinTried = pin !== undefined;
connection.subscribe(async (update) => {
  if (update.t !== 'connection' || update.status !== 'locked') return;
  const answer = await askPin(pinTried);
  pinTried = true;
  connection.unlock(answer);
});
// The terminal's link opened in this same tab changes only the "#".
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#pin=')) {
    takePin();
    location.reload();
  }
});
// Redraw at most once per frame, however many messages came in between.
const store = new AdminStore((run) => requestAnimationFrame(run));
connection.subscribe((update) => store.apply(update));

const page = (name: Page) => document.querySelector<HTMLElement>(`[data-page="${name}"]`)!;

// One map moves between the dashboard and the map page, keeping its tools and state.
const map = document.querySelector<HTMLElement>('#map')!;
const mapManager = initMapManager(map, connection);
const showQuake = bindQuakePreview(connection, mapManager.showQuake);

bindTopbar(connection, (entry) => store.log(entry), {
  confirmEnd: () => confirmAction({
    title: 'Maç bitirilsin mi?',
    text: 'Süre dolmadan maç biter ve en çok puanı olan takım kazanır. Bu geri alınamaz.',
    confirm: 'Maçı bitir',
  }),
  onQuakeAccepted: showQuake,
});

// The network parameters are on the network page, next to their measurements and graphs.
const params = bindParams(connection, document.querySelector<HTMLElement>('#params')!, { include: (p) => !isNetworkParam(p) });
const netParams = bindParams(connection, document.querySelector<HTMLElement>('#net-params')!, { include: isNetworkParam, open: ['net', 'board'] });
const paramSearch = document.querySelector<HTMLInputElement>('#param-search')!;
const paramCount = document.querySelector<HTMLElement>('#param-count')!;
paramSearch.addEventListener('input', () => {
  const shown = params.filter(paramSearch.value);
  paramCount.textContent = paramSearch.value.trim() ? `${shown} parametre gösteriliyor` : '';
});
document.querySelector<HTMLButtonElement>('#param-reset')!.addEventListener('click', async () => {
  const ok = await confirmAction({
    title: 'Bütün parametreler başlangıç değerlerine dönsün mü?',
    text: 'Bu oturumda değiştirilen her değer (ağ gecikmeleri dahil) M1\'in başlangıç değerine döner.',
    confirm: 'Başlangıç değerlerine dön',
  });
  if (!ok) return;
  const result = await connection.command({ name: 'param_reset' });
  store.log({ time: Date.now(), message: result.ok ? 'Parametreler başlangıç değerlerine döndü' : `Parametreler sıfırlanamadı: ${serverError(result.error)}` });
});

function placeMap(name: Page) {
  const slot = document.querySelector<HTMLElement>(`[data-map-slot="${name === 'harita' ? 'harita' : 'panel'}"]`)!;
  if (map.parentElement !== slot) slot.append(map);
}

/** "net.0.up.delay_ms" → "Deneme · giden gecikme"; other names as in the top bar. */
function markText(name: string): string {
  const net = /^net\.(\d)\.(up|down)\.(delay_ms|jitter_ms|loss_pct)$/.exec(name);
  if (net) {
    const who = playerNames(store.state).get(Number(net[1])) ?? `Oyuncu ${Number(net[1]) + 1}`;
    const what = { delay_ms: 'gecikme', jitter_ms: 'jitter', loss_pct: 'kayıp' }[net[3] as 'delay_ms'];
    return `${who} · ${net[2] === 'up' ? 'giden' : 'gelen'} ${what}`;
  }
  return markLabel(name, commandLabel);
}

const graphs = mountGraphs({
  markText,
  root: document.querySelector<HTMLElement>('#graphs')!,
  playerName: (index) => playerNames(store.state).get(index),
  seismicRoot: document.querySelector<HTMLElement>('#seismic')!,
  connection,
});

/** The player chosen on the network page (0-based), or null for everybody. */
let netPlayer: number | null = null;
const netGraphs = mountGraphs({
  focus: () => netPlayer,
  root: document.querySelector<HTMLElement>('#net-graphs')!,
  playerName: (index) => playerNames(store.state).get(index),
  connection,
  group: 'net',
  markText,
});

bindQuickControls(connection, document.querySelector<HTMLElement>('#quick-controls')!);
bindTeamSize(connection, document.querySelector<HTMLElement>('#team-size')!);
bindHitSensor(connection, [...document.querySelectorAll<HTMLButtonElement>('[data-hit-sensor]')],
  (message) => store.log({ time: Date.now(), message }));

// The server pill shows the real state of the admin link, never "online" before the snapshot.
const serverPill = document.querySelector<HTMLElement>('#server-pill')!;
const SERVER_TEXT = {
  connecting: 'Sunucuya bağlanıyor', reconnecting: 'Bağlantı koptu, yeniden deneniyor',
  connected: 'Sunucu çevrimiçi', replaced: 'Başka yönetici bağlandı', locked: 'PIN gerekli',
} as const;

const lastMark = document.querySelector<HTMLElement>('#last-mark')!;
const views: Partial<Record<Page, { render(): void }>> = {
  panel: bindDashboard(store, page('panel')),
  ag: bindNetworkPage(store, page('ag'), connection, (player) => { netPlayer = player; netGraphs.refresh(); }),
  metrikler: bindMetricsPage(store, page('metrikler')),
  deprem: bindQuakePage(store, page('deprem')),
  olaylar: bindEventsPage(store, page('olaylar')),
};

const router = startRouter((name) => {
  placeMap(name);
  views[name]?.render();
  window.dispatchEvent(new Event('ck-page-shown'));
});

// Live regions are written only when their text really changes; writing the same text again
// many times per second would make a screen reader read it again.
function setLive(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

let namesKey = '';
store.subscribe(() => {
  // The names of the players are in the legends of the graphs and in the rows of the parameter tables.
  const names = playerNames(store.state);
  const key = [...names].join(',');
  if (key !== namesKey) {
    namesKey = key;
    params.setPlayerNames(names);
    netParams.setPlayerNames(names);
    graphs.refresh();
    netGraphs.refresh();
  }
  // After a drop the numbers on the page are the last known ones, not live: they are dimmed
  // until the snapshot of the new link comes (the banner of M5-1 says why).
  document.body.classList.toggle('is-stale', store.synced && store.status !== 'connected');
  serverPill.dataset.state = store.status;
  setLive(serverPill, SERVER_TEXT[store.status]);
  setLive(lastMark, store.lastMark
    ? `Son değişiklik ${formatTime(store.lastMark.time)}: ${markLabel(store.lastMark.name, commandLabel)}` : '');
  // Only the page on screen is drawn.
  views[router.current()]?.render();
});

bindJoinToasts(store);

connection.start();
