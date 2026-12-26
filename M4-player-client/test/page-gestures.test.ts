import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lockGameTouches } from '../src/page-gestures.ts';

/** A game screen with one button; `under` is what lies under the finger when it lifts. */
function gameScreen(driving: boolean) {
  const listeners = new Map<string, { run: (event: unknown) => void; passive: boolean | undefined }>();
  const page = { clicks: 0, under: null as unknown };
  const button = {
    closest: (selector: string) => (selector === 'button:not([data-control])' && !driving ? button : null),
    contains: (other: unknown) => other === button,
    click: () => { page.clicks += 1; },
  };
  lockGameTouches({
    ownerDocument: { elementFromPoint: () => page.under },
    addEventListener: (type: string, run: (event: unknown) => void, options?: { passive?: boolean }) => {
      listeners.set(type, { run, passive: options?.passive });
    },
  } as unknown as HTMLElement);
  return { page, button, listeners };
}

const lift = (target: unknown) => ({ target, changedTouches: [{ clientX: 5, clientY: 5 }] });

test('a finger on the game screen is stopped, so an iPhone opens no magnifier', () => {
  const { button, listeners } = gameScreen(true);
  const start = listeners.get('touchstart')!;
  let stopped = false;
  start.run({ target: button, preventDefault: () => { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(start.passive, false, 'a passive listener cannot stop a touch');
});

test('Find me still gets one click, only when the finger lifts on it', () => {
  const { page, button, listeners } = gameScreen(false);
  const end = listeners.get('touchend')!;
  end.run(lift(button));
  assert.equal(page.clicks, 0);
  page.under = button;
  end.run(lift(button));
  assert.equal(page.clicks, 1);
});

test('a driving button gets no extra click', () => {
  const { page, button, listeners } = gameScreen(true);
  page.under = button;
  listeners.get('touchend')!.run(lift(button));
  assert.equal(page.clicks, 0);
});
