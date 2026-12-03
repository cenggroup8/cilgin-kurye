import assert from 'node:assert/strict';
import type { InstancedMesh } from 'three';
import cityPlan from '../../assets/city_plan.json' with { type: 'json' };
import { readGameState } from '../../src/game-state.ts';
import { CarLayer } from '../../src/scene/cars.ts';
import { ObstacleLayer } from '../../src/scene/obstacles.ts';
import { fixedObstacles, parkedCars } from '../../test/fake-server/recording.ts';
import type { Scenario } from './scenarios.ts';

export const scene: Scenario = {
  title: '3B sahne',
  run() {
    const obstacles = new ObstacleLayer(cityPlan);
    const cars = new CarLayer(8);
    const withoutProps = { obstacles: [], npcCars: [] };
    const withProps = { obstacles: fixedObstacles, npcCars: parkedCars };
    const render = (input: typeof withoutProps | typeof withProps) => {
      const frame = readGameState({ phase: 'playing', ...input }, 0, null)!;
      obstacles.update(frame.obstacles);
      cars.update(frame.cars);
      const { cone, board, body, puddle } = obstacles.counts;
      const carBodies = cars.group.getObjectByName('car-bodies') as InstancedMesh;
      return { koni: cone, bariyer: board, kazaAracı: body, suBirikintisi: puddle, duranAraç: carBodies.count };
    };
    const before = render(withoutProps);
    const after = render(withProps);
    assert.deepEqual(before, { koni: 0, bariyer: 0, kazaAracı: 0, suBirikintisi: 0, duranAraç: 0 });
    assert.ok(after.koni > 0 && after.bariyer > 0);
    assert.equal(after.kazaAracı, 1);
    assert.equal(after.suBirikintisi, 1);
    assert.equal(after.duranAraç, 3);
    return [
      { label: 'Engeller olmadan', input: withoutProps, output: before },
      { label: 'Sabit engellerle',
        input: { türler: withProps.obstacles.map(({ type }) => type), npcCars: withProps.npcCars.length }, output: after },
    ];
  },
};
