import assert from 'node:assert/strict';
import { test } from 'node:test';
import { takePin } from '../../src/ui/pin.ts';

function tab() {
  const kept = new Map<string, string>();
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  const urls: string[] = [];
  const open = (hash: string) => takePin({ hash, pathname: '/admin/', search: '' }, store, (url) => urls.push(url));
  return { open, urls };
}

test('the PIN of the terminal link is kept for the tab and leaves the address bar', () => {
  const { open, urls } = tab();
  assert.equal(open(''), undefined);
  assert.equal(open('#pin=K7PM42XR'), 'K7PM42XR');
  assert.deepEqual(urls, ['/admin/']);
  assert.equal(open('#/ag'), 'K7PM42XR'); // after a reload on another page
  assert.deepEqual(urls, ['/admin/']);
  assert.equal(open('#pin=a%26b'), 'a&b');
});
