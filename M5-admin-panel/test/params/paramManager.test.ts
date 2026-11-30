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
  find(tag: string): StubElement | undefined {
    return this.tag === tag ? this : this.children.map((c) => c.find(tag)).find(Boolean);
  }
}

test('Enter sends one param_set, also when the disabled box then fires change', async () => {
  globalThis.document = { createElement: (tag: string) => new StubElement(tag) } as unknown as Document;
  const { bindParams } = await import('../../src/params/paramManager.ts');
  const sent: unknown[] = [];
  let publish!: (event: unknown) => void;
  const connection = {
    subscribe(listener: (event: unknown) => void) { publish = listener; return () => {}; },
    command(command: unknown) { sent.push(command); return new Promise(() => {}); },  // no reply yet
  } as unknown as AdminConnection;
  const root = new StubElement('div');
  bindParams(connection, root as unknown as HTMLElement);
  publish({ t: 'connection', status: 'connected' });
  publish({ t: 'params', list: [{ name: 'game.duration_s', group: 'game', value: 180, min: 60, max: 600 }] });

  const input = root.find('input')!;
  input.value = '240';
  input.listeners.get('keydown')!({ key: 'Enter', preventDefault() {} });
  // The browser: disabling the focused box takes the focus away, and that fires `change`.
  input.listeners.get('change')!({});

  assert.equal(sent.length, 1);
});
