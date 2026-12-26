import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCKS, townPlan } from '../../src/map/town.ts';

type Plan = { buildings: { block: string; kind: string }[] };
const contract: Plan = JSON.parse(readFileSync(new URL('../../../contracts/city_plan.json', import.meta.url), 'utf8'));

test('every block has the buildings of the contract', () => {
  assert.equal(contract.buildings.length, 25);
  for (const { block, kind } of contract.buildings) {
    const [, row, col] = block.split('_').map(Number) as [number, number, number];
    assert.equal(BLOCKS[row]![col], kind[0], block);
  }
});

test('no building stands on a road or in the corner of a store', () => {
  const { houses, slabs } = townPlan();
  assert.ok(houses.length > 80 && slabs.length > 20);
  for (const { box: [x0, z0, x1, z1] } of [...houses, ...slabs]) {
    for (const [a, b] of [[x0, x1], [z0, z1]] as const) assert.ok(a < b && a % 100 >= 10 && b % 100 <= 90);
    for (const x of [x0, x1]) for (const z of [z0, z1]) assert.ok(!((x < 50 || x > 450) && (z < 50 || z > 450)));
  }
});
