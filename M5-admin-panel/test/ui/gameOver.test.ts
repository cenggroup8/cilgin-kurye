import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AdminState, Phase, Snapshot } from '../../src/comm/protocol.ts';
import { bindGameOver, gameResult } from '../../src/ui/gameOver.ts';
import { AdminStore } from '../../src/ui/store.ts';

class Node {
  children: Node[] = [];
  parent: Node | null = null;
  className = '';
  own = '';
  click = () => {};
  get textContent(): string { return this.own + this.children.map((c) => c.textContent).join(' '); }
  set textContent(text: string) { this.own = text; }
  append(...nodes: Node[]) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  replaceChildren(...nodes: Node[]) { this.children = []; this.append(...nodes); }
  remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  attributes: Record<string, string> = {};
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener(_: string, run: () => void) { this.click = run; }
}

function page() {
  const body = new Node();
  const store = new AdminStore((run) => run());
  bindGameOver(store, { body, createElement: () => new Node() } as unknown as Document);
  const state = (phase: Phase): AdminState => ({ phase, timeLeftSeconds: 0, gameCode: '123456', players: [], npcCars: [], obstacles: [], deliveryPoints: [] });
  const samples = (scores: number[]) => scores.map((value, i) => ({ name: `score.${i}`, value, time: 1 }));
  return {
    open: (p: Phase, scores: number[]) => store.apply({ t: 'snapshot', state: state(p), params: [], metrics: samples(scores), board: { connected: false, samples: [] }, events: [] } as Snapshot),
    phase: (p: Phase) => store.apply({ t: 'state', state: state(p) }),
    scores: (scores: number[]) => store.apply({ t: 'metrics', samples: samples(scores) }),
    text: () => body.children[0]!.textContent,
    team: () => body.children[0]!.children[0]!.attributes['data-team'],
    close: () => body.children[0]!.children[0]!.children[2]!.click(),
  };
}

test('the winner is the team with the most points; more than one is a draw', () => {
  assert.deepEqual(gameResult([100, 340, 0, 120]), { best: 340, winners: [1] });
  assert.deepEqual(gameResult([200, 0, 200, 50]), { best: 200, winners: [0, 2] });
  assert.deepEqual(gameResult([0, 0, 0, 0]), { best: 0, winners: [] });
  assert.deepEqual(gameResult([undefined, 10, undefined, undefined]), { best: 10, winners: [1] });
});

test('the plate comes at the end of a game and goes when the next one is set up', () => {
  const p = page();
  p.open('playing', [100, 0, 0, 0]);
  assert.equal(p.text(), '');
  p.phase('ended');
  assert.match(p.text(), /Oyun bitti! Kazanan: Alelade 100 puan/);
  p.scores([100, 250, 0, 0]); // the last points come a moment after the end
  assert.match(p.text(), /Kazanan: Über Eats 250 puan/);
  assert.equal(p.team(), '1'); // the plate has the colour of the winner
  p.phase('lobby');
  assert.equal(p.text(), '');
});

test('a closed plate stays closed until the next end', () => {
  const p = page();
  p.open('ended', [50, 0, 50, 0]); // also when the page is opened after the end
  assert.match(p.text(), /Berabere: Alelade Götür 50 puan/);
  assert.equal(p.team(), '');
  p.close();
  p.phase('ended');
  p.scores([50, 0, 50, 0]);
  assert.equal(p.text(), '');
  p.phase('countdown');
  p.scores([0, 0, 0, 0]);
  p.phase('ended');
  assert.match(p.text(), /Kimse puan alamadı/);
});
