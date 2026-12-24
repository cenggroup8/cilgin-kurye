import assert from 'node:assert/strict';
import type { Obstacle } from '../src/common/types.js';
import {
  addBike, CITY_STAGES, cityWorld, COLLIDE_STAGES, createWorld, EMPTY_STAGES,
  stepPhysics, type PhysicsEvent, type QuakeArea,
} from '../src/physics/index.js';
import type { NpcCarPose } from '../src/traffic/npc/index.js';
import { CITY_PLAN } from '../test/fakes/cityPlan.js';
import { physicsInput } from './physics-input.js';
import { decimal, type Report } from './report.js';

export function collision(speed: number) {
  const world = createWorld();
  const bike = addBike(world, 0, { x: 2.55, y: 0, heading: Math.PI });
  bike.speed = speed;
  const car: NpcCarPose = {
    id: 7, x: 0, y: 0, heading: 0, speed: 0, edgeId: null, lane: 0,
    length: 4.5, width: 1.8, state: 'stopped',
  };
  const { events, carHits } = stepPhysics(world, physicsInput(0, { npcCars: [car] }), { ...EMPTY_STAGES, ...COLLIDE_STAGES });
  const hit = carHits[0];
  return { speed, events, hit, fallen: bike.fallen, fallSpeed: world.params.fallSpeed, finalSpeed: bike.speed };
}

function surface(obstacles: Obstacle[], quake: QuakeArea | null, steer: number, y = -1.75) {
  const world = cityWorld(CITY_PLAN);
  // Its own top speed: the short ride (0.8 s) must not depend on the start value of the game.
  world.params = { ...world.params, topSpeed: 15 };
  const bike = addBike(world, 0, { x: 47, y, heading: 0 });
  bike.speed = 10;
  const ground = world.surfaceAt(bike.x, bike.y, world.params, { obstacles, quake });
  const ticks = steer === 0 ? 24 : 10;
  let maxSlip = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const control = { throttle: 1, brake: 0, steer, seq: tick };
    stepPhysics(world, physicsInput(tick, {
      bikes: [{ player: 0, speedFactor: 1, control }], obstacles, quake,
    }), CITY_STAGES);
    maxSlip = Math.max(maxSlip, Math.abs(bike.slip));
  }
  return { maxSlip, speed: bike.speed, grip: ground.grip, speedCap: ground.speedCap };
}

function barrier(closed: boolean) {
  const world = cityWorld(CITY_PLAN);
  const bike = addBike(world, 0, { x: 48, y: -1.75, heading: 0 });
  bike.speed = 8;
  const obstacles: Obstacle[] = closed ? [{ id: 1, type: 'roadWork', roadId: 0 }] : [];
  const events: PhysicsEvent[] = [];
  for (let tick = 0; tick < 15; tick++) {
    events.push(...stepPhysics(world, physicsInput(tick, { obstacles }), CITY_STAGES).events);
  }
  return { bike, events };
}

export const describeEvents = (events: PhysicsEvent[]) => events.map((event) => {
  if (event.kind === 'fall') return 'Düşme';
  return event.with === 'barrier' ? 'Bariyere çarpma' : 'Çarpışma';
}).join(' + ') || 'Yok';

export function collisions(report: Report) {
  const slow = collision(4);
  const fast = collision(8);
  report.section('Darbe hızı ve düşme eşiği', `Duran NPC #7 · Düşme eşiği ${slow.fallSpeed} m/s`);
  report.table(['Giriş m/s', 'Fizik olayları', 'Son hız m/s', 'CarHit m/s'], [slow, fast].map((result) => [
    String(result.speed), describeEvents(result.events), decimal(result.finalSpeed),
    result.hit ? decimal(result.hit.impactSpeed) : 'Yok',
  ]));
  assert(slow.hit && fast.hit && !slow.fallen && fast.fallen && fast.events.some(({ kind }) => kind === 'fall'),
    'Darbe hızı arttığında beklenen düşme olayı veya CarHit oluşmadı.');

  const open = barrier(false);
  const closed = barrier(true);
  report.section('Fiziksel yol kapatma', 'Yol #0 · Aynı başlangıç konumu ve 8 m/s giriş hızı');
  report.table(['Yol girdisi', 'Fizik olayları', 'Son X m', 'Son hız m/s'], [
    ['Açık', describeEvents(open.events), decimal(open.bike.x), decimal(open.bike.speed)],
    ['Yol çalışması', describeEvents(closed.events), decimal(closed.bike.x), decimal(closed.bike.speed)],
  ]);
  assert(open.events.length === 0 && open.bike.x > closed.bike.x &&
    closed.events.some((event) => event.kind === 'collision' && event.with === 'barrier'),
    'Yol çalışması fiziksel bariyer olarak algılanmadı.');

  const dry = surface([], null, 1);
  const wet = surface([{ id: 1, type: 'puddle', roadId: 0, lane: 0 }], null, 1);
  const shake = surface([], { x: 50, y: -1.75, radius: 30, strength: 5 }, 1);
  report.section('Tutuş ve kayma', 'Tüm zeminlerde 10 m/s giriş hızı, tam gaz ve tam sağ dönüş.');
  report.table(['Zemin girdisi', 'Yol tutuşu', 'En yüksek yanal hız m/s'], [
    ['Kuru', decimal(dry.grip), decimal(dry.maxSlip)],
    ['Su birikintisi', decimal(wet.grip), decimal(wet.maxSlip)],
    ['Deprem bölgesi', decimal(shake.grip), decimal(shake.maxSlip)],
  ]);
  assert(wet.maxSlip > dry.maxSlip + 0.5 && shake.maxSlip > dry.maxSlip + 0.5, 'Islak zeminde veya depremde kayma artmadı.');

  const clear = surface([], null, 0, -5.25);
  const accident = surface([{ id: 2, type: 'accident', roadId: 0, lane: 0 }], null, 0, -5.25);
  report.section('Kazanın komşu şeride etkisi', 'Düz sürüş · 10 m/s giriş hızı ve tam gaz');
  report.table(['Yol girdisi', 'Bölge sınırı m/s', 'Son hız m/s'], [
    ['Kaza yok', 'Yok', decimal(clear.speed)],
    ['Yan şeritte kaza', String(accident.speedCap ?? 'Yok'), decimal(accident.speed)],
  ]);
  assert(accident.speedCap !== null && accident.speed <= accident.speedCap && clear.speed > accident.speed,
    'Kaza bölgesindeki hız sınırı uygulanmadı.');
  return `Darbe 4 → 8 m/s ile düşme · Yan şeritte kaza sınırı ${decimal(accident.speed)} m/s`;
}
