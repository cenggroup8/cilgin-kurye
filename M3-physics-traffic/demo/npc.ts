import assert from 'node:assert/strict';
import type { Obstacle } from '../src/common/types.js';
import { heavyTrafficFromEffect, NpcTraffic, roadSpeeds, type NpcCarPose } from '../src/traffic/npc/index.js';
import { makeGridGraph } from '../test/fakes/fakeRoadGraph.js';
import { player, run } from '../test/traffic/npc/helpers.js';

const ROAD = 33;
const SEED = 7;
const graph = makeGridGraph();
const SECONDS = 60;

function traffic(carCount: number, obstacles: Obstacle[], effect = 0) {
  const params = { carCount, ...heavyTrafficFromEffect(effect) };
  const npc = new NpcTraffic(graph, { seed: SEED, params });
  const condition = obstacles[0]?.type === 'roadWork' ? 'kapalı'
    : effect > 0 ? `yoğunluk etkisi=${effect}` : 'açık';
  console.log(`  Girdi  NPC hedefi=${carCount}, yol #${ROAD} ${condition}`);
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
  console.log(`  Çıktı  şehirde ${out.metrics.carCount} araç, yolda en çok ${peakCarsOnRoad} araç, yol ortalaması ${mean === null ? 'ölçüm yok' : `${mean.toFixed(2)} m/s`}`);
  return { count: out.metrics.carCount, mean, peakCarsOnRoad };
}

function following(stoppedMotorcycle: boolean) {
  const reference = player(0, 75, -1.75);
  const eastboundEdge = 2;
  const npc = new NpcTraffic(graph, { seed: 4, params: { carCount: 120, minSpawnDistance: 20 } });
  console.log(`  Girdi  izlenen şerit noktası=(75, -1.75) m, motosiklet=${stoppedMotorcycle ? 'duruyor' : 'yok'} · seed=4, NPC hedefi=120`);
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
  console.log(`  Çıktı  en yakın NPC #${nearest.id}, merkezler arası=${distance.toFixed(2)} m, o andaki hız=${nearest.speed.toFixed(2)} m/s`);
  return { distance, speed: nearest.speed };
}

export function npc() {
  console.log(`  Her koşul seed=${SEED} ile ${SECONDS} simülasyon saniyesi. Yol ölçümü 10. saniyeden başlayarak saniyede bir.`);
  const low = traffic(20, []);
  const normal = traffic(30, []);
  const jam = traffic(30, [{ id: 1, type: 'heavyTraffic', roadId: ROAD }], 0.75);
  const closed = traffic(30, [{ id: 2, type: 'roadWork', roadId: ROAD }]);
  assert(low.count === 20 && normal.count === 30 && jam.count > normal.count && jam.mean !== null &&
    normal.mean !== null && jam.mean < normal.mean && closed.peakCarsOnRoad === 0,
    'Araç sayısı, yoğunluk veya yol kapatma beklenen trafik çıktısını vermedi.');

  const free = following(false);
  const stopped = following(true);
  assert(stopped.distance > 3.3 && stopped.distance > free.distance && stopped.speed < free.speed,
    'NPC, duran motosikletin arkasında beklenen takip mesafesini korumadı.');
}
