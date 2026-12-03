import assert from 'node:assert/strict';
import { Controls, type Control } from '../../src/controls/controls.ts';
import type { Scenario } from './scenarios.ts';

export const controls: Scenario = {
  title: 'Kontroller',
  run(holdTicks?: number) {
    const sent: Control[] = [];
    const controller = new Controls((sample) => sent.push(sample), { ownClock: false });
    const ticks = holdTicks ?? 15;
    controller.start();
    controller.set('pedal', 'throttle');
    controller.set('direction', 'right');
    for (let i = 0; i < ticks; i++) controller.step(1 / 30);
    const gas = sent.at(-1)!;
    controller.set('pedal', 'brake');
    controller.set('direction');
    for (let i = 0; i < ticks; i++) controller.step(1 / 30);
    const brake = sent.at(-1)!;
    controller.stop();
    if (holdTicks === undefined) assert.deepEqual(gas, { seq: 16, throttle: 1, brake: 0, steer: 1 });
    if (holdTicks === undefined) assert.deepEqual(brake, { seq: 31, throttle: 0, brake: 1, steer: 0 });
    const sample = ({ seq, throttle, steer, brake }: Control) => ({
      'Kontrol numarası (seq)': seq, 'Gaz (throttle)': throttle, 'Fren (brake)': brake, 'Yön (steer)': steer,
    });
    const step = `${ticks} × Controls.step(1 / 30) → son kontrol örneği`;
    return [
      { label: 'Gaz ve sağ dönüş', input: { 'Basılı tuşlar': 'Gaz + Sağ', 'Kontrol adımı': ticks },
        steps: ['Controls.set("pedal", "throttle")', 'Controls.set("direction", "right")', step], output: sample(gas) },
      { label: 'Fren', input: { 'Basılı tuşlar': 'Fren', 'Kontrol adımı': ticks },
        steps: ['Controls.set("pedal", "brake")', 'Controls.set("direction")', step], output: sample(brake) },
    ];
  },
};
