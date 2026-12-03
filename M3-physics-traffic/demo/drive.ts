import assert from 'node:assert/strict';
import {
  addBike, BIKE_STAGES, createWorld, EMPTY_STAGES, Predictor, stepPhysics,
  type BikeControl, type BikeState,
} from '../src/physics/index.js';
import { physicsInput, TICK_S } from './physics-input.js';
import { decimal, type Report } from './report.js';

const START = { x: 0, y: 0, heading: 0 };
const STAGES = { ...EMPTY_STAGES, ...BIKE_STAGES };

function ride(report: Report) {
  const world = createWorld();
  const bike = addBike(world, 0, START);
  let tick = 0;
  const rows: string[][] = [];
  let accelerationSpeed = 0;
  let turnSpeed = 0;
  let turned = false;
  for (const [name, throttle, brake, steer, ticks] of [
    ['Gaz', 1, 0, 0, 60],
    ['Sağa dönüş', 0, 0, 0.5, 12],
    ['Fren', 0, 1, 0, 18],
  ] as const) {
    for (let i = 0; i < ticks; i++, tick++) {
      const control = { throttle, brake, steer, seq: tick };
      stepPhysics(world, physicsInput(tick, { bikes: [{ player: 0, speedFactor: 1, control }] }), STAGES);
    }
    const heading = bike.heading * 180 / Math.PI;
    rows.push([
      name, `${throttle} / ${decimal(steer, 1)} / ${brake}`, String(ticks), decimal(bike.speed),
      decimal(heading, 1), `${decimal(bike.x, 1)} / ${decimal(bike.y, 1)}`,
    ]);
    if (name === 'Gaz') accelerationSpeed = bike.speed;
    if (name === 'Sağa dönüş') {
      turnSpeed = bike.speed;
      turned = heading < -1;
    }
  }
  report.table(['Komut', 'Gaz / yön / fren', 'Tik', 'Hız m/s', 'Yön °', 'X / Y m'], rows, 3);
  assert(accelerationSpeed > 5 && turned && bike.speed < turnSpeed / 2, 'Gaz, dönüş veya fren beklenen etkiyi göstermedi.');
  return { turnSpeed, brakeSpeed: bike.speed };
}

export function predict(delay: number) {
  const world = createWorld();
  const server = addBike(world, 0, START);
  const phone = new Predictor(0, START);
  const correctionTick = 20;
  const beforeCorrectionOffset = 1;
  const receiveTick = correctionTick + delay;
  const control = (seq: number): BikeControl => ({ seq, throttle: seq < 0 ? 0 : 1, brake: 0, steer: 0 });
  const snapshots: BikeState[] = [];

  // Match the prediction to the server tick at which the same input has been processed.
  for (let tick = 0; tick <= receiveTick + delay; tick++) {
    if (tick === correctionTick) server.x -= beforeCorrectionOffset;
    const state = stepPhysics(world, physicsInput(tick, {
      bikes: [{ player: 0, speedFactor: 1, control: control(tick - delay) }],
    }), STAGES).bikes[0];
    snapshots.push(state);
  }
  for (let tick = 0; tick < receiveTick; tick++) {
    phone.step(control(tick));
    const state = snapshots[tick - delay];
    if (state) phone.onServerState(state, state.lastSeq);
  }
  phone.step(control(receiveTick));
  const alignedServerX = snapshots[receiveTick + delay].x;
  const state = snapshots[receiveTick - delay];
  const before = Math.abs(phone.bike.x - alignedServerX);
  const drawX = phone.drawPose().x;
  phone.onServerState(state, state.lastSeq);
  const after = Math.abs(phone.bike.x - alignedServerX);
  const drawingJump = Math.abs(phone.drawPose().x - drawX);
  return {
    delayMs: Math.round(delay * TICK_S * 1000), before, after, replayed: phone.pending, drawingJump,
  };
}

export function drive(report: Report) {
  report.section('Gaz, dönüş ve fren', 'Aynı motosikletin başlangıç hızı 0 m/s. Komutlar sırayla uygulanıyor.');
  const { turnSpeed, brakeSpeed } = ride(report);

  report.section('İstemci tahmini', 'Sunucu konumuna 1 m düzeltme uygulanıyor. Tek değişken ağ gecikmesi.');
  const results = [predict(0), predict(4)];
  assert(results.every(({ before, after, replayed, drawingJump }, i) =>
    before > 0.9 && after < 0.001 && replayed === i * 8 && drawingJump < 0.001),
  'Gecikmeli durumla uzlaştırma beklenen sonucu vermedi.');
  report.table(['Gecikme', 'Konum hatası m', 'Tekrarlanan girdi', 'Görsel sıçrama m'], results.map((result) => [
    `${result.delayMs} ms`, `${decimal(result.before)} → ${decimal(result.after)}`,
    String(result.replayed), decimal(result.drawingJump),
  ]));
  return `Fren ${decimal(turnSpeed)} → ${decimal(brakeSpeed)} m/s · Tahmin hatası ${decimal(results[1].after)} m`;
}
