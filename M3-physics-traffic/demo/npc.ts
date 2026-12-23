import assert from 'node:assert/strict';
import type { Obstacle } from '../src/common/types.js';
import { heavyTrafficFromEffect, NpcTraffic, roadSpeeds, type NpcCarPose } from '../src/traffic/npc/index.js';
import { makeGridGraph } from '../test/fakes/fakeRoadGraph.js';
import { player, run } from '../test/traffic/npc/helpers.js';
import { bar, decimal, type Report } from './report.js';

const ROAD = 33;
const SEED = 7;
const graph = makeGridGraph();
const SECONDS = 60;

export function traffic(carCount: number, obstacles: Obstacle[], effect = 0) {
  const params = { carCount, ...heavyTrafficFromEffect(effect) };
  const npc = new NpcTraffic(graph, { seed: SEED, params });
  let sum = 0;
  let samples = 0;
  let peakCarsOnRoad = 0;
  const out = run(npc, SECONDS * 30, () => ({ obstacles }), ({ cars }, tick) => {
    if (tick < 10 * 30 || tick % 30 !== 0) return;
    const speed = roadSpeeds(graph, cars).get(ROAD);
    if (speed !== undefined) {
      samples++;
      sum += speed;
    }
    const onRoad = cars.filter(({ edgeId }) => edgeId !== null && graph.edges[edgeId].roadId === ROAD).length;
    peakCarsOnRoad = Math.max(peakCarsOnRoad, onRoad);
  });
  const mean = samples === 0 ? null : sum / samples;
  return { count: out.metrics.carCount, mean, peakCarsOnRoad };
}

function following(stoppedMotorcycle: boolean) {
  const reference = player(0, 75, -1.75);
  const eastboundEdge = 2;
  const npc = new NpcTraffic(graph, { seed: 4, params: { carCount: 120, minSpawnDistance: 20 } });
  let nearest: NpcCarPose | undefined;
  let distance = Infinity;
  run(npc, SECONDS * 30, () => ({ players: stoppedMotorcycle ? [reference] : [] }), ({ cars }) => {
    for (const car of cars) {
      if (car.edgeId !== eastboundEdge || car.x > reference.x) continue;
      const gap = reference.x - car.x;
      if (gap < distance) {
        distance = gap;
        nearest = car;
      }
    }
  });
  assert(nearest, 'İzlenen şeritte araç ölçülemedi.');
  return { id: nearest.id, distance, speed: nearest.speed };
}

export function npc(report: Report) {
  report.section(`Yol #${ROAD} üzerinde akış`, `${SECONDS} simülasyon saniyesi · Tohum ${SEED} · 10. saniyeden sonra 1 Hz ölçüm`);
  const low = traffic(20, []);
  const normal = traffic(30, []);
  const jam = traffic(30, [{ id: 1, type: 'heavyTraffic', roadId: ROAD }], 0.75);
  const closed = traffic(30, [{ id: 2, type: 'roadWork', roadId: ROAD }]);
  const maxMeanSpeed = Math.max(low.mean ?? 0, normal.mean ?? 0, jam.mean ?? 0);
  report.table(['Yol girdisi', 'NPC hedefi', 'Şehirde', 'Yolda maks.', 'Ort. m/s', 'Hız'], [
    { label: 'Açık', target: 20, ...low },
    { label: 'Açık', target: 30, ...normal },
    { label: 'Yoğunluk 0,75', target: 30, ...jam },
    { label: 'Kapalı', target: 30, ...closed },
  ].map(({ label, target, count, peakCarsOnRoad, mean }) => [
    label, String(target), String(count), String(peakCarsOnRoad),
    mean === null ? '—' : decimal(mean), mean === null ? '' : bar(mean, maxMeanSpeed),
  ]), 2);
  assert(low.count === 20 && normal.count === 30 && jam.count > normal.count && jam.mean !== null &&
    normal.mean !== null && jam.mean < normal.mean && closed.peakCarsOnRoad === 0,
    'Araç sayısı, yoğunluk veya yol kapatma beklenen trafik çıktısını vermedi.');

  report.section('Aynı şeritte takip', 'Ölçüm noktası X=75, Y=−1,75 m · Tohum 4 · 120 NPC');
  const free = following(false);
  const stopped = following(true);
  report.table(['Şerit girdisi', 'En yakın NPC', 'Mesafe m', 'O andaki hız m/s'], [
    ['Motosiklet yok', String(free.id), decimal(free.distance), decimal(free.speed)],
    ['Duran motosiklet', String(stopped.id), decimal(stopped.distance), decimal(stopped.speed)],
  ]);
  assert(stopped.distance > 3.3 && stopped.distance > free.distance && stopped.speed < free.speed,
    'NPC, duran motosikletin arkasında beklenen takip mesafesini korumadı.');
  return `Yoğun trafikte yol hızı ${decimal(normal.mean)} → ${decimal(jam.mean)} m/s`;
}
