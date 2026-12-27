import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { AdminConnection } from '../../src/comm/connection.ts';

// The module imports its CSS for the build; Node has no loader for it.
registerHooks({
  load(url, context, next) {
    return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
  },
});

/** Only what the parameter forms use from an element. */
class StubElement {
  tag: string;
  value = '';
  disabled = false;
  dataset: Record<string, string> = {};
  children: StubElement[] = [];
  listeners = new Map<string, (event: unknown) => void>();
  constructor(tag: string) { this.tag = tag; }
  setAttribute() {}
  append(...nodes: StubElement[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: StubElement[]) { this.children = nodes; }
  querySelectorAll() { return []; }
  addEventListener(type: string, listener: (event: unknown) => void) { this.listeners.set(type, listener); }
  hidden = false;
  style = { setProperty() {} };
  parentOf(root: StubElement): StubElement | undefined {
    const walk = (n: StubElement): StubElement | undefined => (n.children.includes(this) ? n : n.children.map(walk).find(Boolean));
    return walk(root);
  }
  find(tag: string): StubElement | undefined {
    return this.tag === tag ? this : this.children.map((c) => c.find(tag)).find(Boolean);
  }
}

function findAll(node: StubElement, tag: string): StubElement[] {
  return [...(node.tag === tag ? [node] : []), ...node.children.flatMap((c) => findAll(c, tag))];
}

/** A form with one parameter and a connection that records the commands; `reply` answers the next one. */
async function setup(reply: 'never' | 'ok' | 'refused' = 'never') {
  globalThis.document = { createElement: (tag: string) => new StubElement(tag) } as unknown as Document;
  const { bindParams } = await import('../../src/params/paramManager.ts');
  const sent: Array<{ name: string; args: { name: string; value: number } }> = [];
  let publish!: (event: unknown) => void;
  const connection = {
    subscribe(listener: (event: unknown) => void) { publish = listener; return () => {}; },
    command(command: { name: string; args: { name: string; value: number } }) {
      sent.push(command);
      if (reply === 'never') return new Promise(() => {});
      return Promise.resolve(reply === 'ok' ? { ok: true } : { ok: false, error: 'out_of_range' });
    },
  } as unknown as AdminConnection;
  const root = new StubElement('div');
  bindParams(connection, root as unknown as HTMLElement);
  publish({ t: 'connection', status: 'connected' });
  publish({ t: 'params', list: [{ name: 'game.duration_s', group: 'game', value: 180, min: 60, max: 600 }] });
  const [slider, input] = findAll(root, 'input') as [StubElement, StubElement];
  const [confirm, cancel] = findAll(root, 'button') as [StubElement, StubElement];
  const actions = confirm.parentOf(root)!;
  return { input, slider, confirm, cancel, actions, sent, publish };
}

/** What the browser does when the thumb is let go, or when the box is left after typing. */
const letGo = (input: StubElement) => input.listeners.get('change')?.({});
const click = (button: StubElement) => button.listeners.get('click')!({});
const settle = () => new Promise((done) => setTimeout(done, 0));
const type = (input: StubElement, value: string) => {
  input.value = value;
  input.listeners.get('input')!({});
};

test('a typed value waits for the tick, also when the box is left', async () => {
  const f = await setup('ok');
  assert.equal(f.actions.hidden, true);
  for (const text of ['2', '24', '240']) type(f.input, text);
  letGo(f.input);
  assert.equal(f.sent.length, 0);
  assert.deepEqual([f.actions.hidden, f.confirm.disabled], [false, false]);
  click(f.confirm);
  assert.deepEqual(f.sent, [{ name: 'param_set', args: { name: 'game.duration_s', value: 240 } }]);
  await settle();
  assert.deepEqual([f.input.value, f.actions.hidden], ['240', true]);
});

test('the cross gives the old value back and sends nothing', async () => {
  const f = await setup();
  type(f.input, '240');
  click(f.cancel);
  assert.deepEqual([f.input.value, f.slider.value, f.actions.hidden, f.sent.length], ['180', '180', true, 0]);
});

test('the slider needs no tick: it sends when it is let go, also after a typed value', async () => {
  const f = await setup('ok');
  type(f.input, '240');
  type(f.slider, '300');
  assert.equal(f.actions.hidden, true);
  letGo(f.slider);
  assert.deepEqual(f.sent.map((c) => c.args.value), [300]);
});

test('a value that is not allowed never goes out', async () => {
  const f = await setup('ok');
  for (const text of ['9999', '', '2x']) {
    type(f.input, text);
    assert.equal(f.confirm.disabled, true);
    f.input.listeners.get('keydown')!({ key: 'Enter', preventDefault() {} });
  }
  assert.equal(f.sent.length, 0);
});

test('Enter sends only once, Esc gives the old value back and sends nothing', async () => {
  const f = await setup();
  type(f.input, '240');
  f.input.listeners.get('keydown')!({ key: 'Enter', preventDefault() {} });
  f.input.listeners.get('keydown')!({ key: 'Enter', preventDefault() {} });
  letGo(f.input);
  assert.equal(f.sent.length, 1);
  const g = await setup();
  type(g.input, '300');
  g.input.listeners.get('keydown')!({ key: 'Escape' });
  letGo(g.input);
  assert.equal(g.input.value, '180');
  assert.equal(g.sent.length, 0);
});

test('when the server refuses, the old value comes back', async () => {
  const f = await setup('refused');
  type(f.input, '500');
  click(f.confirm);
  await settle();
  assert.deepEqual([f.input.value, f.slider.value, f.actions.hidden], ['180', '180', true]);
});

test('values given while one is on its way: only the last one goes out after the reply', async () => {
  const f = await setup('ok');
  for (const v of ['200', '210', '220', '230']) { type(f.slider, v); letGo(f.slider); }
  assert.equal(f.sent.length, 1);
  await settle();
  assert.deepEqual(f.sent.map((c) => c.args.value), [200, 230]);
  assert.equal(f.input.value, '230');
  // A thumb that is still held is not sent by the reply.
  type(f.slider, '300');
  letGo(f.slider);
  type(f.slider, '400');
  await settle();
  assert.deepEqual(f.sent.map((c) => c.args.value), [200, 230, 300]);
  assert.equal(f.input.value, '400');
});

test('the slider and the box follow each other, and dragging sends nothing until the thumb is let go', async () => {
  const f = await setup('ok');
  assert.equal(f.slider.value, '180');
  type(f.input, '240');
  assert.equal(f.slider.value, '240');
  type(f.input, '9999'); // not allowed: the thumb stays
  assert.equal(f.slider.value, '240');
  type(f.slider, '301.7');
  assert.equal(f.input.value, '302');
  for (let i = 60; i <= 600; i++) type(f.slider, String(i)); // a long drag
  assert.equal(f.input.value, '600');
  assert.equal(f.sent.length, 0);
  letGo(f.slider);
  assert.deepEqual(f.sent, [{ name: 'param_set', args: { name: 'game.duration_s', value: 600 } }]);
});

test('Esc and a change from the server move the slider too', async () => {
  const f = await setup();
  type(f.slider, '500');
  f.slider.listeners.get('keydown')!({ key: 'Escape' });
  assert.deepEqual([f.input.value, f.slider.value], ['180', '180']);
  f.publish({ t: 'param', name: 'game.duration_s', value: 90 });
  assert.deepEqual([f.input.value, f.slider.value], ['90', '90']);
  // While the thumb is held, another change does not pull it away.
  type(f.slider, '500');
  (globalThis.document as unknown as { activeElement: unknown }).activeElement = f.slider;
  f.publish({ t: 'param', name: 'game.duration_s', value: 100 });
  assert.deepEqual([f.input.value, f.slider.value], ['500', '500']);
});

test('the slider is off while the server is away', async () => {
  const f = await setup();
  f.publish({ t: 'connection', status: 'reconnecting' });
  assert.equal(f.slider.disabled, true);
  f.publish({ t: 'connection', status: 'connected' });
  assert.equal(f.slider.disabled, false);
});
