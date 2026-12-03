import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindMenu, menuPlan, type PageScreen } from '../../src/screens/menu.ts';

/** A page with the buttons and the menu in one row, like #session-actions, and the inside of the menu. */
function setup(replay = false) {
  const page: unknown[] = ['fullscreen', 'sound', 'MENU', 'leave', 'help'];
  const inside: unknown[] = [];
  const take = (nodes: unknown[]) => {
    for (const node of nodes) {
      for (const list of [page, inside]) {
        const at = list.indexOf(node);
        if (at >= 0) list.splice(at, 1);
      }
    }
  };
  const touchInside = Symbol('a touch inside of the menu');
  const menu = {
    hidden: true,
    open: false,
    contains: (node: unknown) => node === touchInside,
    before(...nodes: unknown[]) { take(nodes); page.splice(page.indexOf('MENU'), 0, ...nodes); },
    after(...nodes: unknown[]) { take(nodes); page.splice(page.indexOf('MENU') + 1, 0, ...nodes); },
  };
  let listener: ((event: { target: unknown }) => void) | undefined;
  const show = bindMenu({
    menu, replay,
    inside: { append(...nodes: unknown[]) { take(nodes); inside.push(...nodes); } },
    beforeMenu: ['fullscreen', 'sound'],
    afterMenu: ['leave', 'help'],
    document: { addEventListener: (_type, l) => { listener = l; } },
  });
  return { menu, page, inside, show, touch: (target: unknown) => listener!({ target }), touchInside };
}

test('menuPlan: the join screen has no menu; the game screen has it with the buttons inside', () => {
  assert.deepEqual(menuPlan('join', false), { visible: false, actionsInside: false });
  assert.deepEqual(menuPlan('join', true), { visible: false, actionsInside: false });
  assert.deepEqual(menuPlan('game', false), { visible: true, actionsInside: true });
  assert.deepEqual(menuPlan('game', true), { visible: true, actionsInside: true });
});

test('menuPlan: the other screens show the menu only for the demo options', () => {
  for (const screen of ['lobby', 'countdown', 'end'] as PageScreen[]) {
    assert.deepEqual(menuPlan(screen, false), { visible: false, actionsInside: false }, screen);
    assert.deepEqual(menuPlan(screen, true), { visible: true, actionsInside: false }, screen);
  }
});

test('on the game screen the three buttons and the help are in the menu, and the menu is closed', () => {
  const t = setup();
  t.show('game');
  assert.equal(t.menu.hidden, false);
  assert.equal(t.menu.open, false);
  assert.deepEqual(t.inside, ['fullscreen', 'sound', 'leave', 'help']);
  assert.deepEqual(t.page, ['MENU']);
});

test('after the game the buttons are back in their old order and without --replay the menu is hidden', () => {
  const t = setup();
  t.show('game');
  t.show('end');
  assert.deepEqual(t.page, ['fullscreen', 'sound', 'MENU', 'leave', 'help']);
  assert.deepEqual(t.inside, []);
  assert.equal(t.menu.hidden, true);
});

test('with --replay the menu stays on the lobby and end screens, with the buttons outside', () => {
  const t = setup(true);
  t.show('lobby');
  assert.equal(t.menu.hidden, false);
  assert.deepEqual(t.page, ['fullscreen', 'sound', 'MENU', 'leave', 'help']);
  t.show('join');
  assert.equal(t.menu.hidden, true);
});

test('the menu is closed when the game screen is left', () => {
  const t = setup();
  t.show('game');
  t.menu.open = true;
  t.show('end');
  assert.equal(t.menu.open, false);
  t.show('game');
  t.menu.open = true;
  t.show('lobby');
  assert.equal(t.menu.open, false);
});

test('the menu is closed when a screen is entered, also the game screen', () => {
  const t = setup(true);
  t.show('lobby');
  t.menu.open = true;
  t.show('game');
  assert.equal(t.menu.open, false);
});

test('a touch outside of an open menu closes it; a touch inside does not; a closed menu stays closed', () => {
  const t = setup();
  t.show('game');
  t.menu.open = true;
  t.touch(t.touchInside);
  assert.equal(t.menu.open, true);
  t.touch(Symbol('the game'));
  assert.equal(t.menu.open, false);
  t.touch(Symbol('the game'));
  assert.equal(t.menu.open, false);
});

test('there is one menu: showing a screen never gives the buttons to two places', () => {
  const t = setup(true);
  for (const screen of ['join', 'lobby', 'countdown', 'game', 'end', 'game', 'join'] as PageScreen[]) {
    t.show(screen);
    const all = [...t.page, ...t.inside].filter((n) => n !== 'MENU');
    assert.deepEqual([...all].sort(), ['fullscreen', 'help', 'leave', 'sound'], screen);
  }
});
