import assert from 'node:assert/strict';
import cityPlan from '../../assets/city_plan.json' with { type: 'json' };
import { BikePredictor, TICK_S, type BikePose } from '../../src/predict/bike-predictor.ts';
import { DemoPhysics } from '../../test/fake-server/physics.ts';
import type { Example, Scenario } from './scenarios.ts';

export const prediction: Scenario = {
  title: 'Konum tahmini',
  run(): Example[] {
    const pose = { x: 30, z: 1.75, heading: 90, speed: 0, lean: 0, sliding: false, fallen: false };
    const server = new DemoPhysics();
    server.spawn(0, pose);
    const phone = new BikePredictor(cityPlan);
    phone.reset(0, pose, 0);
    const sent = 30;
    const ack = 20;
    for (let seq = 1; seq <= sent; seq++) {
      const control = { seq, throttle: 1, brake: 0, steer: 0 };
      phone.track(control);
      if (seq <= ack) server.step(seq, [{ id: 0, control }], { obstacles: [], cars: [], quake: null }, false);
    }
    phone.advance(TICK_S);
    const before = phone.pose()!;
    const pending = phone.pending;
    const confirmed = server.pose(0)!;
    phone.onServerState(confirmed, ack);
    const after = phone.pose()!;
    assert.equal(pending, 30);
    assert.equal(phone.pending, 10);
    assert.ok(Math.hypot(before.x - after.x, before.z - after.z) < 1e-6);
    const position = ({ x, z }: BikePose) => `x ${x.toFixed(3)} m · z ${z.toFixed(3)} m`;
    return [
      { label: 'Sunucu onayı gelmeden',
        input: { 'Gönderilen kontrol': sent, 'Onaylanan kontrol': 0, 'Sürüş girdisi': 'Gaz tam açık · yön düz',
          'Başlangıç konumu': position(pose) },
        steps: [`${sent} × BikePredictor.track(kontrol)`, 'BikePredictor.advance(TICK_S)', 'BikePredictor.pose()'],
        output: { 'Bekleyen kontrol': pending, 'Çizilen konum': position(before) } },
      { label: 'Gecikmeli onay gelince',
        input: { 'Gönderilen kontrol': sent, 'Onaylanan kontrol': ack, 'Sunucu konumu': position(confirmed) },
        steps: [`BikePredictor.onServerState(sunucuKonumu, ${ack})`, 'BikePredictor.pose()'],
        output: { 'Yeniden uygulanan kontrol': phone.pending, 'Çizilen konum': position(after) } },
    ];
  },
};
