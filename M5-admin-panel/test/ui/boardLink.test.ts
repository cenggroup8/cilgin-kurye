import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { ConnectionStatus } from '../../src/comm/connection.ts';
import type { Snapshot } from '../../src/comm/protocol.ts';
import { bindBoardLink, howLong } from '../../src/ui/boardLink.ts';
import { AdminStore } from '../../src/ui/store.ts';

class Node {
  children: Node[] = [];
  parent: Node | null = null;
  className = '';
  innerHTML = '';
  own = '';
  dataset: Record<string, string> = {};
  classList = { add: (name: string) => { this.className += ` ${name}`; } };
  get textContent(): string { return this.own + this.children.map((c) => c.textContent).filter(Boolean).join(' '); }
  set textContent(text: string) { this.own = text; }
  append(...nodes: Node[]) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  replaceChildren(...nodes: Node[]) { this.children = []; this.append(...nodes); }
  remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  setAttribute() {}
}

/** A page with the plate, on a clock that the test moves. */
function page(t: { after(run: () => void): void }) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  const body = new Node();
  const pill = new Node();
  const store = new AdminStore((run) => run());
  const stop = bindBoardLink(store, pill as unknown as HTMLElement, { body, createElement: () => new Node() } as unknown as Document);
  t.after(() => { stop(); mock.timers.reset(); });
  const state = { phase: 'lobby', timeLeftSeconds: 0, gameCode: '123456', players: [], npcCars: [], obstacles: [], deliveryPoints: [] };
  const link = (status: ConnectionStatus) => store.apply({ t: 'connection', status });
  return {
    link,
    open(connected: boolean) {
      link('connected');
      store.apply({ t: 'snapshot', state, params: [], metrics: [], board: { connected, samples: [] }, events: [] } as unknown as Snapshot);
    },
    board: (connected: boolean) => store.apply({ t: 'board', board: { connected, samples: [] } }),
    /** In small steps: a timer that starts in a timer counts from its own time. */
    wait(ms: number) { for (let t = 0; t < ms; t += 100) mock.timers.tick(100); },
    plate: () => `${pill.dataset.state}: ${pill.textContent}`,
    log: () => store.events.map((e) => e.message),
    cards: () => body.children[0]!.children.map((c) => c.textContent),
  };
}

test('how long the board is away', () => {
  assert.deepEqual([0, 59_900, 60_000, 3_900_000].map(howLong), ['0 sn', '59 sn', '1 dk', '1 sa 5 dk']);
});

test('opening the page shows the state but no card', (t) => {
  const p = page(t);
  assert.equal(p.plate(), 'waiting: Tahta bekleniyor');
  p.open(true);
  p.board(true);
  assert.equal(p.plate(), 'online: Tahta bağlı');
  assert.deepEqual(p.cards(), []);
});

test('a lost board makes a card and the plate counts; the card goes away by itself', (t) => {
  const p = page(t);
  p.open(true);
  p.board(false);
  assert.match(p.cards()[0]!, /bağlantısı koptu/);
  p.wait(12_000);
  assert.deepEqual(p.cards(), []);
  assert.equal(p.plate(), 'offline: Tahta bağlı değil 12 sn önce koptu');
  p.board(true);
  assert.match(p.cards()[0]!, /Tahta bağlandı! 12 sn sonra geri geldi/);
  assert.equal(p.plate(), 'online: Tahta bağlı');
  assert.deepEqual(p.log().sort(), ['Tahta bağlandı (12 sn sonra)', 'Tahtanın bağlantısı koptu']);
});

test('a board that comes and goes quickly shows one card, the newest, for its whole time', (t) => {
  const p = page(t);
  p.open(false);
  p.board(true);
  p.wait(4000);
  p.board(false);
  p.wait(4000); // the time of the first card is over
  assert.equal(p.cards().length, 1);
  assert.match(p.cards()[0]!, /koptu/);
});

test('without the server the state is unknown, and only a real change makes a card afterwards', (t) => {
  const p = page(t);
  p.open(true);
  p.link('reconnecting');
  assert.equal(p.plate(), 'unknown: Tahta durumu bilinmiyor');
  p.open(true);
  assert.deepEqual(p.cards(), []);
  p.link('reconnecting');
  p.open(false);
  assert.match(p.cards()[0]!, /koptu/);
});
