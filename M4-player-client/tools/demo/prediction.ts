import assert from 'node:assert/strict';
import cityPlan from '../../assets/city_plan.json' with { type: 'json' };
import { BikePredictor, TICK_S, type BikePose } from '../../src/predict/bike-predictor.ts';
import { DemoPhysics } from '../../test/fake-server/physics.ts';
import type { Scenario } from './scenarios.ts';

export const prediction: Scenario = {
  title: 'Konum tahmini',
  run() {
    const pose = { x: 30, z: 1.75, heading: 90, speed: 0, lean: 0, sliding: false, fallen: false };
    const server = new DemoPhysics();
    server.spawn(0, pose);
    const phone = new BikePredictor(cityPlan);
    phone.reset(0, pose, 0);
    for (let seq = 1; seq <= 30; seq++) {
      const control = { seq, throttle: 1, brake: 0, steer: 0 };
      phone.track(control);
      if (seq <= 20) server.step(seq, [{ id: 0, control }], { obstacles: [], cars: [], quake: null }, false);
    }
    phone.advance(TICK_S);
    const before = phone.pose()!;
    const pending = phone.pending;
    const confirmed = server.pose(0)!;
    phone.onServerState(confirmed, 20);
    const after = phone.pose()!;
    assert.equal(pending, 30);
    assert.equal(phone.pending, 10);
    assert.ok(Math.hypot(before.x - after.x, before.z - after.z) < 1e-6);
    const position = ({ x, z }: BikePose) => ({ x: Number(x.toFixed(3)), z: Number(z.toFixed(3)) });
    return [
      { label: 'Sunucu onayı gelmeden', input: { gönderilen: 30, onaylanan: 0 },
        output: { bekleyenKontrol: pending, çizilenKonum: position(before) } },
      { label: 'Gecikmeli onay gelince', input: { gönderilen: 30, onaylanan: 20, sunucuKonumu: position(confirmed) },
        output: { yenidenUygulananKontrol: phone.pending, çizilenKonum: position(after) } },
    ];
  },
};
