import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { AdminState, Snapshot } from '../../src/comm/protocol.ts';
import { bindJoinToasts, toastText } from '../../src/ui/joinToasts.ts';
import { people, playerColors, playerName, playerNames, roster, rosterChanges } from '../../src/ui/roster.ts';
import { AdminStore, couriers, teamRows } from '../../src/ui/store.ts';

type P = AdminState['players'][number];
// The server always sends eight places; an empty one has no name and counts as a bot place.
const empty = (id: number): P => ({ id, team: Math.floor(id / 2), name: '', bot: true, connected: false, x: 0, z: 0, fallen: false });
const person = (id: number, team: number, name: string, over: Partial<P> = {}): P => ({ id, team, name, bot: false, connected: true, x: 0, z: 0, fallen: false, ...over });
const lobby = (...taken: P[]): AdminState => ({
  phase: 'lobby', timeLeftSeconds: 300, gameCode: '123456', npcCars: [], obstacles: [], deliveryPoints: [],
  players: Array.from({ length: 8 }, (_, id) => taken.find((p) => p.id === id) ?? empty(id)),
});

test('only the taken places are players: the empty ones of the server do not count', () => {
  const list = roster(lobby(person(0, 1, 'Ayşe'), person(3, 3, 'Mehmet')));
  assert.deepEqual(list.map((p) => [p.id, p.name, p.team]), [[0, 'Ayşe', 1], [3, 'Mehmet', 3]]);
  assert.equal(roster(lobby()).length, 0);
});

test('an older server that sends no names: every place counts, as before', () => {
  const old = { ...lobby(), players: [{ id: 0, team: 0, x: 0, z: 0, fallen: false }, { id: 1, team: 0, x: 0, z: 0, fallen: true }] };
  assert.deepEqual(roster(old).map((p) => p.name), ['Oyuncu 1', 'Oyuncu 2']);
});

test('bots are marked, a lost phone is connected false, people() leaves the bots out', () => {
  const state = lobby(person(0, 0, 'Ayşe'), person(1, 0, 'Bot 1', { bot: true }), person(2, 1, 'Can', { connected: false, bot: true }));
  const list = roster(state);
  assert.deepEqual(list.map((p) => [p.name, p.bot, p.connected]), [['Ayşe', false, true], ['Bot 1', true, true], ['Can', false, false]]);
  assert.deepEqual(people(list).map((p) => p.name), ['Ayşe', 'Can']);
});

test('changes: joined, lost, returned, left; the bots of a new game are not news', () => {
  const a = roster(lobby(person(0, 0, 'Ayşe')));
  const b = roster(lobby(person(0, 0, 'Ayşe'), person(1, 2, 'Mehmet')));
  assert.deepEqual(rosterChanges(a, b).map((c) => [c.kind, c.player.name]), [['joined', 'Mehmet']]);
  const lost = roster(lobby(person(0, 0, 'Ayşe', { connected: false }), person(1, 2, 'Mehmet')));
  assert.deepEqual(rosterChanges(b, lost).map((c) => [c.kind, c.player.name]), [['lost', 'Ayşe']]);
  assert.deepEqual(rosterChanges(lost, b).map((c) => [c.kind, c.player.name]), [['returned', 'Ayşe']]);
  assert.deepEqual(rosterChanges(b, a).map((c) => [c.kind, c.player.name]), [['left', 'Mehmet']]);
  const started = roster(lobby(person(0, 0, 'Ayşe'), person(1, 0, 'Bot 1', { bot: true }), person(2, 1, 'Bot 2', { bot: true })));
  assert.deepEqual(rosterChanges(roster(lobby(person(0, 0, 'Ayşe'))), started), []);
});

test('toast text names the player and the team', () => {
  const p = roster(lobby(person(0, 1, 'Ayşe')))[0]!;
  assert.deepEqual(toastText({ kind: 'joined', player: p }), { title: 'Ayşe bağlandı', detail: 'Über Eats takımı' });
  assert.equal(toastText({ kind: 'lost', player: p }).title, 'Ayşe bağlantısı koptu');
});

test('team rows list the names of the team and count only the taken places', () => {
  const snap = { t: 'snapshot', state: lobby(person(0, 0, 'Ayşe'), person(1, 0, 'Can'), person(4, 2, 'Zeynep')), params: [], metrics: [], board: { connected: false, samples: [] }, events: [] } as Snapshot;
  const store = new AdminStore((run) => run());
  store.apply(snap);
  const rows = teamRows(store);
  assert.deepEqual(rows.map((r) => r.players), [2, 0, 1, 0]);
  assert.deepEqual(rows[0]!.members.map((m) => m.name), ['Ayşe', 'Can']);
  assert.equal(couriers(store)!.total, 3);
});

// ── the card that drops in ──
class Node {
  children: Node[] = [];
  attrs = new Map<string, string>();
  classes = new Set<string>();
  props = new Map<string, string>();
  textContent = '';
  className = '';
  parent: Node | null = null;
  style = { setProperty: (k: string, v: string) => this.props.set(k, v) };
  classList = { add: (c: string) => this.classes.add(c) };
  get lastElementChild() { return this.children[this.children.length - 1] ?? null; }
  append(...n: Node[]) { for (const c of n) { c.parent = this; this.children.push(c); } }
  prepend(...n: Node[]) { for (const c of n) { c.parent = this; this.children.unshift(c); } }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
}
const fakeDoc = () => {
  const body = new Node();
  return { body, createElement: () => new Node() } as unknown as Document & { body: Node };
};

test('a card drops in for a new player, not for the ones who were there, and goes away by itself', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const doc = fakeDoc();
    const store = new AdminStore((run) => run());
    const snapshot = (state: AdminState) => ({ t: 'snapshot', state, params: [], metrics: [], board: { connected: false, samples: [] }, events: [] }) as Snapshot;
    store.apply(snapshot(lobby(person(0, 0, 'Ayşe')))); // already there when the page opens
    bindJoinToasts(store, doc);
    store.apply({ t: 'state', state: lobby(person(0, 0, 'Ayşe')) });
    const host = doc.body.children[0]!;
    assert.equal(host.children.length, 0, 'the first state only fills the list');
    store.apply({ t: 'state', state: lobby(person(0, 0, 'Ayşe'), person(1, 3, 'Mehmet')) });
    assert.equal(host.children.length, 1);
    assert.equal(host.children[0]!.children[1]!.children[0]!.textContent, 'Mehmet bağlandı');
    assert.equal(host.children[0]!.props.get('--team'), '#ffc21a');
    const [badge] = host.children[0]!.children[1]!.children[1]!.children; // the wide logo of the team
    assert.deepEqual([badge!.className, badge!.attrs.get('data-team'), badge!.textContent], ['team-wide', '3', 'Zigros Yemek']);
    assert.ok(store.events.some((e) => e.message.startsWith('Mehmet bağlandı')), 'it is in the event list too');
    store.apply({ t: 'state', state: lobby(person(0, 0, 'Ayşe'), person(1, 3, 'Mehmet')) });
    assert.equal(host.children.length, 1, 'no second card for the same news');
    mock.timers.tick(5000);
    assert.ok(host.children[0]!.classes.has('is-leaving'));
    mock.timers.tick(400);
    assert.equal(host.children.length, 0);
  } finally {
    mock.timers.reset();
  }
});

test('the names for the network page, the graphs and the parameter rows: the typed name, or "Oyuncu N" while it is not known', () => {
  const names = playerNames(lobby(person(0, 0, 'Ayşe'), person(3, 2, 'Mehmet Can')));
  assert.equal(playerName(names, 0), 'Ayşe');
  assert.equal(playerName(names, 3), 'Mehmet Can');
  assert.equal(playerName(names, 1), 'Oyuncu 2'); // an empty place
  assert.equal(playerName(playerNames(undefined), 5), 'Oyuncu 6');
});

test('team mates never have the same colour, also when both places are even', () => {
  const at = (id: number, team: number) => ({ id, team });
  // Bots are dealt over the teams in turn: 0 and 4 are both blue.
  assert.deepEqual([...playerColors([at(0, 0), at(4, 0), at(1, 1), at(5, 1)]).entries()],
    [[0, '#50a0ff'], [1, '#009628'], [4, '#003cdc'], [5, '#5aff5a']]);
  // An even and an odd place keep the colours of the game, whoever comes first.
  assert.deepEqual([...playerColors([at(1, 0), at(2, 0)]).values()], ['#003cdc', '#50a0ff']);
});
