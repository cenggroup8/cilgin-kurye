import { TEAM_TONES } from './format.ts';
import { roster, rosterChanges, teamName, type RosterChange, type RosterPlayer } from './roster.ts';
import type { AdminStore } from './store.ts';
import { teamLogo, teamWord } from './teamBadge.ts';

// A small card drops in from the top when a player joins, loses the phone or comes back, so the
// admin sees at once that somebody new is there and what the name is. Each card goes away by itself.

const SHOW_MS = 5000;
const MOST = 4;

export function toastText(change: RosterChange): { title: string; detail: string } {
  const { player } = change;
  const team = `${teamName(player.team)} takımı`;
  switch (change.kind) {
    case 'joined': return { title: `${player.name} bağlandı`, detail: team };
    case 'returned': return { title: `${player.name} geri döndü`, detail: team };
    case 'lost': return { title: `${player.name} bağlantısı koptu`, detail: team };
    case 'left': return { title: `${player.name} ayrıldı`, detail: team };
  }
}

export function bindJoinToasts(store: AdminStore, doc: Document = document) {
  const host = doc.createElement('div');
  host.className = 'toasts';
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  doc.body.append(host);

  let before: RosterPlayer[] | null = null;
  let synced = false;

  function show(change: RosterChange) {
    const { title, detail } = toastText(change);
    const card = doc.createElement('div');
    card.className = `toast toast-${change.kind}`;
    card.style.setProperty('--team', TEAM_TONES[change.player.team] ?? '#94a3b8');
    const icon = doc.createElement('span');
    icon.className = 'toast-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = change.kind === 'joined' || change.kind === 'returned' ? '＋' : '–';
    const text = doc.createElement('div');
    const strong = doc.createElement('strong');
    strong.textContent = title;
    const small = doc.createElement('small');
    const rest = doc.createElement('span');
    rest.textContent = 'takımı';
    small.append(teamLogo(change.player.team, doc), teamWord(change.player.team, doc), rest);
    text.append(strong, small);
    card.append(icon, text);
    host.prepend(card);
    while (host.children.length > MOST) host.lastElementChild?.remove();
    setTimeout(() => {
      card.classList.add('is-leaving');
      setTimeout(() => card.remove(), 400);
    }, SHOW_MS);
    store.log({ time: Date.now(), message: `${title} (${detail})` });
  }

  return store.subscribe(() => {
    if (!store.synced) {
      synced = false;
      before = null;
      return;
    }
    const now = roster(store.state);
    // The first state after a (re)connect only fills the list: nobody is "new" then.
    if (!synced || before === null) {
      synced = true;
      before = now;
      return;
    }
    // `before` is moved first: writing to the event list wakes this listener again.
    const changes = rosterChanges(before, now);
    before = now;
    for (const change of changes) show(change);
  });
}
