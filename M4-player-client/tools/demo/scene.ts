import assert from 'node:assert/strict';
import type { InstancedMesh } from 'three';
import cityPlan from '../../assets/city_plan.json' with { type: 'json' };
import { readGameState } from '../../src/game-state.ts';
import { CarLayer } from '../../src/scene/cars.ts';
import { ObstacleLayer } from '../../src/scene/obstacles.ts';
import { recordedState, ticksPerSecond } from '../../test/fake-server/recording.ts';
import type { Scenario } from './scenarios.ts';

export const scene: Scenario = {
  title: '3B sahne',
  run(keep?: number) {
    const obstacles = new ObstacleLayer(cityPlan);
    const cars = new CarLayer();
    const render = (tick: number, keepObstacles: boolean) => {
      const state = recordedState(tick, tick, [], keepObstacles);
      const frame = readGameState(state, 0, null)!;
      obstacles.update(frame.obstacles);
      cars.update(frame.cars);
      const { cone, board, body, puddle } = obstacles.counts;
      const carBodies = cars.group.getObjectByName('car-bodies') as InstancedMesh;
      return {
        input: { yolEngeli: state.obstacles.length, trafikAracı: state.npcCars.length },
        output: { koni: cone, bariyer: board, kazaAracı: body, suBirikintisi: puddle, trafikAracı: carBodies.count },
      };
    };
    const tick = 31 * ticksPerSecond;
    const example = (label: string, keepObstacles: boolean, { input, output }: ReturnType<typeof render>) => ({
      label,
      input: { 'Kayıt zamanı': `${tick / ticksPerSecond} sn`, 'Engelleri koru': keepObstacles ? 'Evet' : 'Hayır',
        'Gelen yol engeli': input.yolEngeli, 'Gelen trafik aracı': input.trafikAracı },
      steps: [`recordedState(${tick}, ${tick}, [], ${keepObstacles})`, 'readGameState(durum, 0, null)',
        'ObstacleLayer.update(engeller)', 'CarLayer.update(araçlar)'],
      output: { 'Koni': output.koni, 'Bariyer': output.bariyer, 'Kaza aracı': output.kazaAracı,
        'Su birikintisi': output.suBirikintisi, 'Çizilen trafik aracı': output.trafikAracı },
    });
    if (keep !== undefined) {
      const enabled = keep === 1;
      return [example(enabled ? 'Engeller açıkken' : 'Engeller olmadan', enabled, render(tick, enabled))];
    }
    const before = render(tick, false);
    const after = render(tick, true);
    assert.deepEqual(before.output, { koni: 0, bariyer: 0, kazaAracı: 0, suBirikintisi: 0, trafikAracı: 1 });
    assert.ok(after.output.koni > 0 && after.output.bariyer > 0);
    assert.equal(after.output.kazaAracı, 4);
    assert.equal(after.output.suBirikintisi, 4);
    assert.equal(after.output.trafikAracı, after.input.trafikAracı);
    return [example('Engeller olmadan', false, before), example('Engeller açıkken', true, after)];
  },
};
