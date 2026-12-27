import type { AdminStore } from './store.ts';

// The link to the LED board, bottom left on every page: a computer and the board with a cable
// between them. Linked: the plug is in, light runs along the cable, the LEDs are on. Lost: the plug
// is out, the plate is red and counts how long. At the moment it changes, a big card with the same
// picture comes out of that corner, so it is seen while looking at the map.

export type LinkState = 'waiting' | 'online' | 'offline' | 'unknown';

const FLASH_MS = { online: 5000, offline: 9000 } as const;
const LEAVE_MS = 300;

const LABEL: Record<LinkState, string> = {
  waiting: 'Tahta bekleniyor', online: 'Tahta bağlı', offline: 'Tahta bağlı değil', unknown: 'Tahta durumu bilinmiyor',
};

/** "12 sn", "3 dk", "1 sa 5 dk" */
export function howLong(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} sn`;
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} dk` : `${Math.floor(min / 60)} sa ${min % 60} dk`;
}

const leds = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) =>
  `<circle class="bl-led bl-led-${(row * 2 + col) % 4}" cx="${129 + col * 9}" cy="${15 + row * 9}" r="3"/>`)).join('');
/** Drawn back to front: the cables go behind the computer and the board when the plug is pulled out. */
const SCENE = `<svg class="bl-scene" viewBox="0 0 160 48" aria-hidden="true">
<g class="bl-left"><path class="bl-cable" d="M14 24H68"/><path class="bl-prong" d="M74 20.5h7M74 27.5h7"/><rect class="bl-plug" x="63" y="16" width="12" height="16" rx="3"/></g>
<g class="bl-right"><path class="bl-cable" d="M90 24H146"/><rect class="bl-plug" x="77" y="15" width="14" height="18" rx="3"/></g>
<path class="bl-flow" d="M40 24H62M92 24H120"/>
<circle class="bl-ring" cx="76" cy="24" r="12"/>
<path class="bl-spark" d="M76 5v8M66 9l4 6M86 9l-4 6M76 43v-8M66 39l4-6M86 39l-4-6"/>
<path class="bl-body" d="M7 9h30v22H7zM3 33h38l-3 6H6z"/><path class="bl-screen" d="M11 13h22v14H11z"/>
<rect class="bl-body" x="121" y="7" width="34" height="34" rx="4"/>${leds}
</svg>`;

export function bindBoardLink(store: AdminStore, pill: HTMLElement, doc: Document = document, now: () => number = Date.now) {
  const el = (tag: string, className: string, text = '') => {
    const e = doc.createElement(tag);
    e.className = className;
    e.textContent = text;
    return e;
  };
  const scene = () => {
    const e = el('span', 'bl-picture');
    e.innerHTML = SCENE;
    return e;
  };
  const label = el('strong', 'bl-label', LABEL.waiting);
  const detail = el('small', 'bl-detail');
  pill.replaceChildren(scene(), label, detail);
  pill.dataset.state = 'waiting';

  // The live region is there from the start: a screen reader reads only what is put into it later.
  const host = el('div', 'board-flash-host');
  host.setAttribute('role', 'status');
  doc.body.append(host);

  let shown: LinkState = 'waiting';
  /** The last link state the server told; undefined before the first one. */
  let known: boolean | undefined;
  /** When this page saw the link go; undefined when it was already gone before. */
  let lostAt: number | undefined;
  let timers: Array<ReturnType<typeof setTimeout>> = [];

  function tellHowLong() {
    const text = shown === 'offline' && lostAt !== undefined ? `${howLong(now() - lostAt)} önce koptu` : '';
    if (detail.textContent !== text) detail.textContent = text;
  }

  function flash(online: boolean, away: number | undefined) {
    timers.forEach(clearTimeout);
    const card = el('div', 'board-flash');
    card.dataset.state = online ? 'online' : 'offline';
    const text = el('div', 'board-flash-text');
    text.append(
      el('strong', '', online ? 'Tahta bağlandı!' : 'Tahtanın bağlantısı koptu!'),
      el('small', '', !online ? 'LED\'ler son görüntüde kalabilir.'
        : away === undefined ? 'LED\'ler artık oyunu gösteriyor.' : `${howLong(away)} sonra geri geldi.`),
    );
    card.append(scene(), text);
    host.replaceChildren(card); // a board that comes and goes quickly never makes a pile of cards
    timers = [setTimeout(() => {
      card.classList.add('is-leaving');
      timers = [setTimeout(() => card.remove(), LEAVE_MS)];
    }, FLASH_MS[online ? 'online' : 'offline'])];
    // With the time in the event list, a loss can be found again after the match.
    store.log({ time: now(), message: online ? `Tahta bağlandı${away === undefined ? '' : ` (${howLong(away)} sonra)`}` : 'Tahtanın bağlantısı koptu' });
  }

  const unsubscribe = store.subscribe(() => {
    // Without the link to the server nobody knows how the board is.
    const live = store.synced && store.status === 'connected' && store.board !== undefined;
    const online = store.board?.connected === true;
    const next: LinkState = live ? (online ? 'online' : 'offline') : store.synced ? 'unknown' : 'waiting';
    // The first state after the page opens only fills the plate; nothing has changed then.
    if (live && known !== online) {
      const away = lostAt === undefined ? undefined : now() - lostAt;
      const changed = known !== undefined;
      known = online;
      lostAt = !online && changed ? now() : undefined;
      if (changed) flash(online, away);
    }
    if (next === shown) return;
    shown = next;
    pill.dataset.state = next;
    label.textContent = LABEL[next];
    tellHowLong();
  });
  const clock = setInterval(tellHowLong, 1000);
  return () => {
    unsubscribe();
    clearInterval(clock);
    timers.forEach(clearTimeout);
  };
}
