import assert from 'node:assert/strict';
import type { Obstacle } from '../src/common/types.js';
import {
  addBike, CITY_STAGES, cityWorld, COLLIDE_STAGES, createWorld, EMPTY_STAGES,
  stepPhysics, type PhysicsEvent, type QuakeArea,
} from '../src/physics/index.js';
import type { NpcCarPose } from '../src/traffic/npc/index.js';
import { CITY_PLAN } from '../test/fakes/cityPlan.js';
import { physicsInput } from './physics-input.js';

function collision(speed: number) {
  const world = createWorld();
  const bike = addBike(world, 0, { x: 2.55, y: 0, heading: Math.PI });
  bike.speed = speed;
  const car: NpcCarPose = {
    id: 7, x: 0, y: 0, heading: 0, speed: 0, edgeId: null, lane: 0,
    length: 4.5, width: 1.8, state: 'stopped',
  };
  console.log(`  Girdi  duran NPC #${car.id}, motosiklet=${speed} m/s, düşme eşiği=${world.params.fallSpeed} m/s`);
  const { events, carHits } = stepPhysics(world, physicsInput(0, { npcCars: [car] }), { ...EMPTY_STAGES, ...COLLIDE_STAGES });
  const hit = carHits[0];
  console.log(`  Çıktı  olaylar=${events.map(({ kind }) => kind).join(' + ')}, hız=${bike.speed.toFixed(2)} m/s, CarHit=${hit?.impactSpeed.toFixed(2) ?? 'yok'} m/s`);
  return { events, hit, fallen: bike.fallen };
}

function surface(label: string, obstacles: Obstacle[], quake: QuakeArea | null, steer: number, y = -1.75) {
  const world = cityWorld(CITY_PLAN);
  const bike = addBike(world, 0, { x: 47, y, heading: 0 });
  bike.speed = 10;
  const ground = world.surfaceAt(bike.x, bike.y, world.params, { obstacles, quake });
  const ticks = steer === 0 ? 24 : 10;
  let maxSlip = 0;
  console.log(`  Girdi  ${label} · başlangıç hızı=10 m/s, steer=${steer}, gaz=1, ${ticks} tik`);
  for (let tick = 0; tick < ticks; tick++) {
    const control = { throttle: 1, brake: 0, steer, seq: tick };
    stepPhysics(world, physicsInput(tick, {
      bikes: [{ player: 0, speedFactor: 1, control }], obstacles, quake,
    }), CITY_STAGES);
    maxSlip = Math.max(maxSlip, Math.abs(bike.slip));
  }
  console.log(`  Çıktı  tutuş=${ground.grip.toFixed(2)}, en yüksek yanal hız=${maxSlip.toFixed(2)} m/s, son hız=${bike.speed.toFixed(2)} m/s`);
  if (ground.speedCap !== null) console.log(`  Çıktı  bölge hız sınırı=${ground.speedCap} m/s`);
  return { maxSlip, speed: bike.speed, speedCap: ground.speedCap };
}

function barrier(closed: boolean) {
  const world = cityWorld(CITY_PLAN);
  const bike = addBike(world, 0, { x: 48, y: -1.75, heading: 0 });
  bike.speed = 8;
  const obstacles: Obstacle[] = closed ? [{ id: 1, type: 'roadWork', roadId: 0 }] : [];
  console.log(`  Girdi  yol #0 ${closed ? 'yol çalışması nedeniyle kapalı' : 'açık'}, başlangıç hızı=8 m/s, 15 tik`);
  const events: PhysicsEvent[] = [];
  for (let tick = 0; tick < 15; tick++) {
    events.push(...stepPhysics(world, physicsInput(tick, { obstacles }), CITY_STAGES).events);
  }
  const names = events.map((event) => event.kind === 'collision' ? `${event.kind}(${event.with})` : event.kind);
  console.log(`  Çıktı  olaylar=${names.join(' + ') || 'yok'}, x=${bike.x.toFixed(2)} m, hız=${bike.speed.toFixed(2)} m/s`);
  return { bike, events };
}

export function collisions() {
  const slow = collision(4);
  const fast = collision(8);
  assert(slow.hit && fast.hit && !slow.fallen && fast.fallen && fast.events.some(({ kind }) => kind === 'fall'),
    'Darbe hızı arttığında beklenen düşme olayı veya CarHit oluşmadı.');

  const open = barrier(false);
  const closed = barrier(true);
  assert(open.events.length === 0 && open.bike.x > closed.bike.x &&
    closed.events.some((event) => event.kind === 'collision' && event.with === 'barrier'),
    'Yol çalışması fiziksel bariyer olarak algılanmadı.');

  const dry = surface('Kuru yol', [], null, 1);
  const wet = surface('Su birikintisi', [{ id: 1, type: 'puddle', roadId: 0, lane: 0 }], null, 1);
  const shake = surface('Deprem bölgesi', [], { x: 50, y: -1.75, radius: 30, strength: 5 }, 1);
  assert(wet.maxSlip > dry.maxSlip + 0.5 && shake.maxSlip > dry.maxSlip + 0.5, 'Islak zeminde veya depremde kayma artmadı.');

  const clear = surface('Düz sürüş, kaza yok', [], null, 0, -5.25);
  const accident = surface('Düz sürüş, yan şeritte kaza', [{ id: 2, type: 'accident', roadId: 0, lane: 0 }], null, 0, -5.25);
  assert(accident.speedCap !== null && accident.speed <= accident.speedCap && clear.speed > accident.speed,
    'Kaza bölgesindeki hız sınırı uygulanmadı.');
}
