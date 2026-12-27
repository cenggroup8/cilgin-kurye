import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BikePredictor, TICK_S, type BikePose } from '../src/predict/bike-predictor.ts';
import cityPlan from '../assets/city_plan.json' with { type: 'json' };
import { DemoPhysics } from './fake-server/physics.ts';

const start = { x: 30, z: 1.75, heading: 90, speed: 0, lean: 0, sliding: false, fallen: false };
const calm = { obstacles: [], cars: [], quake: null };
const gas = (seq: number, steer = 0) => ({ seq, throttle: 1, brake: 0, steer });

test('the phone predicts the same pose as the demo server', () => {
  const server = new DemoPhysics();
  server.spawn(3, start);
  const phone = new BikePredictor(cityPlan);
  phone.reset(3, start, 0);
  for (let seq = 1; seq <= 75; seq++) {
    const control = gas(seq, seq > 40 ? 0.6 : 0);
    phone.track(control);
    phone.advance(TICK_S);
    server.step(seq, [{ id: 3, control }], calm, false);
  }
  const a = phone.pose()!;
  const b = server.pose(3)!;
  assert.ok(a.x > 40, 'rides east');
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6);
  assert.ok(Math.abs(a.heading - b.heading) < 1e-6);
});

test('the phone stops at the depot of another team and rides into the own one, without waiting for the server', () => {
  const atDepot = { ...start, x: 2, z: 18, speed: 15 }; // on the road west of the blue depot, looking into it
  const ride = (team: number) => {
    const phone = new BikePredictor(cityPlan);
    phone.reset(3, atDepot, 0);
    phone.setTeam(team);
    for (let seq = 1; seq <= 30; seq++) {
      phone.track(gas(seq));
      phone.advance(TICK_S);
    }
    return phone.pose()!;
  };
  assert.ok(ride(0).x > 15 && !ride(0).fallen);
  assert.ok(ride(1).x < 10 && ride(1).fallen);
});

test('while the package comes into the box the phone stands with the server, and starts in the same tick', () => {
  const HOLD = 33;
  const DELAY = 6; // ticks from the phone to the server, and the same back
  const server = new DemoPhysics();
  server.spawn(3, start);
  const phone = new BikePredictor(cityPlan);
  phone.reset(3, start, 0);
  const wire: { seq: number; throttle: number; brake: number; steer: number }[] = [];
  const states: { pose: BikePose; seq: number; hold: number }[] = [];
  let used = 0;
  let worst = 0;
  for (let tick = 1; tick <= 90; tick++) {
    // The rider holds the throttle all the time.
    const control = phone.allowed(gas(tick));
    const before = phone.pose()!;
    phone.track(control);
    phone.advance(TICK_S);
    worst = Math.max(worst, Math.abs(phone.pose()!.x - before.x - before.speed * TICK_S));
    wire.push(control);
    if (tick > DELAY) {
      const got = wire[tick - DELAY - 1]!;
      used++;
      // The server does not listen during its first HOLD ticks.
      server.step(used, [{ id: 3, control: used <= HOLD ? { ...got, throttle: 0, brake: 0, steer: 0 } : got }], calm, false);
    }
    states.push({ pose: server.pose(3)!, seq: used, hold: Math.max(0, HOLD - used) });
    const late = states[tick - DELAY - 1];
    if (late) phone.onServerState(late.pose, late.seq, late.hold);
    if (tick === HOLD - 2) assert.ok(Math.abs(phone.pose()!.x - start.x) < 0.05, 'stands');
  }
  assert.ok(server.pose(3)!.x > 32, 'rides off after it');
  assert.ok(worst < 0.2, `no jump in the picture: ${worst}`);
  assert.equal(wire[HOLD - 1]!.throttle, 0);
  assert.equal(wire[HOLD]!.throttle, 1, 'the first tick after the hold is not lost');
});

test('the presentation server and phone drive through a building with the same pose', () => {
  const insideBuildingPath = { ...start, x: 50, heading: 180 };
  const server = new DemoPhysics(true);
  server.spawn(0, insideBuildingPath);
  const phone = new BikePredictor(cityPlan, true);
  phone.reset(0, insideBuildingPath, 0);

  for (let seq = 1; seq <= 90; seq++) {
    const control = gas(seq);
    server.stepPresentation([{ id: 0, control }]);
    phone.track(control);
    phone.advance(TICK_S);
    if (seq === 60) phone.onServerState(server.pose(0)!, seq);
  }

  const serverPose = server.pose(0)!;
  assert.ok(serverPose.z > 25, 'passes through the building south of the road');
  assert.equal(serverPose.fallen, false);
  assert.equal(server.penaltyTicks(0, 90), 0);
  assert.ok(Math.hypot(phone.pose()!.x - serverPose.x, phone.pose()!.z - serverPose.z) < 1e-6);
});

test('a late server state keeps the drawn pose and replays the newer controls', () => {
  const server = new DemoPhysics();
  server.spawn(0, start);
  const phone = new BikePredictor(cityPlan);
  phone.reset(0, start, 0);
  for (let seq = 1; seq <= 30; seq++) {
    phone.track(gas(seq));
    if (seq <= 20) server.step(seq, [{ id: 0, control: gas(seq) }], calm, false);
  }
  phone.advance(TICK_S);
  const before = phone.pose()!;
  phone.onServerState(server.pose(0)!, 20);
  const after = phone.pose()!;
  assert.equal(phone.pending, 10);
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 1e-6);
});

test('a late server state during a slide does not move the motorcycle sideways', () => {
  const server = new DemoPhysics();
  server.spawn(0, start);
  const phone = new BikePredictor(cityPlan);
  phone.reset(0, start, 0);
  const late = 6; // 100 ms up + 100 ms down, in ticks
  const drawn: { x: number; z: number }[] = [];
  const real: BikePose[] = [];
  let slides = 0;
  for (let seq = 1; seq <= 150; seq++) {
    const control = gas(seq, seq % 75 > 45 ? 1 : 0);
    phone.track(control);
    phone.advance(TICK_S);
    drawn.push(phone.pose()!);
    server.step(seq, [{ id: 0, control }], calm, false);
    real.push(server.pose(0)!);
    if (real.at(-1)!.fallen) break;
    if (real.at(-1)!.sliding) slides++;
    if (seq > late) phone.onServerState(real[seq - late - 1]!, seq - late);
  }
  const worst = Math.max(...real.filter((r) => !r.fallen).map((r, i) => Math.hypot(drawn[i]!.x - r.x, drawn[i]!.z - r.z)));
  assert.ok(slides > 10, `slides (${slides} ticks)`);
  assert.ok(worst < 0.01, `largest difference ${worst.toFixed(2)} m`);
});

test('the drawn pose slides between two ticks', () => {
  const phone = new BikePredictor(cityPlan);
  phone.reset(0, { ...start, speed: 10 }, 0);
  phone.track(gas(1));
  const first = phone.pose()!.x;
  phone.advance(TICK_S / 2);
  const half = phone.pose()!.x;
  phone.advance(TICK_S / 2);
  const full = phone.pose()!.x;
  assert.ok(first < half && half < full);
});
