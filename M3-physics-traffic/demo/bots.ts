import assert from 'node:assert/strict';
import { fromContractPoint } from '../src/common/coords.js';
import type { Obstacle } from '../src/common/types.js';
import { addBike, CITY_STAGES, cityWorld, stepPhysics } from '../src/physics/index.js';
import { BotFleet, type BotControl, type BotPhase } from '../src/traffic/bots/index.js';
import { CITY_PLAN } from '../test/fakes/cityPlan.js';
import { candidatePoints, DELIVERY_RADIUS_M, runWithM1, STOP_SPEED_MPS } from '../test/traffic/bots/m1Rules.js';
import { physicsInput, TICK_S } from './physics-input.js';
import { bar, decimal, seconds, type Report } from './report.js';

const TEAM = 0;
const TARGET = 17;
const SEED = 1;
const CLOSED_ROAD = 0;
const EVENTS = [
  ['toStore', 'Mağazaya yöneldi'],
  ['pickupEvent', 'Paket alındı'],
  ['toDelivery', 'Hedefe yöneldi'],
  ['deliver', 'Teslim için frenledi'],
  ['deliveryEvent', 'Paket teslim edildi'],
] as const;

type Event = BotPhase | 'pickupEvent' | 'deliveryEvent';

export function deliver(skill: number, closeRoad = false) {
  const world = cityWorld(CITY_PLAN);
  const fleet = new BotFleet(CITY_PLAN);
  const bot = fleet.addBot(0, TEAM, { skill, seed: SEED });
  const pickup = CITY_PLAN.stores[TEAM].pickup;
  const store = fromContractPoint(pickup.x, pickup.z);
  const bike = addBike(world, 0, { x: store.x - pickup.radius_m - 1, y: store.y, heading: 0 });
  const target = candidatePoints(CITY_PLAN).get(TARGET);
  assert(target, 'Teslimat hedefi şehir planında yok.');

  const events = new Map<Event, { at: number; control?: BotControl }>();
  const roadIds = () => bot.routeEdges.map((edge) => fleet.planner.graph.edges[edge].roadId);
  let obstacles: Obstacle[] = [];
  let closure: { at: number; before: number[]; after?: number[] } | undefined;
  let tick = 0;
  const result = runWithM1(CITY_PLAN, bot, {
    get x() { return bike.x; },
    get y() { return bike.y; },
    get heading() { return bike.heading; },
    get speed() { return bike.speed; },
    get fallen() { return bike.fallen; },
    step(control) {
      const at = tick * TICK_S;
      if (!events.has(bot.phase)) events.set(bot.phase, { at, control });
      if (closure && !closure.after) {
        closure.after = roadIds();
      } else if (closeRoad && !closure && bot.phase === 'toDelivery') {
        closure = { at, before: roadIds() };
        obstacles = [{ id: 1, type: 'roadWork', roadId: CLOSED_ROAD }];
        fleet.update(obstacles);
      }
      stepPhysics(world, physicsInput(tick++, {
        bikes: [{ player: 0, speedFactor: 1, control }], obstacles,
      }), CITY_STAGES);
    },
  }, TEAM, [TARGET], {
    maxSeconds: 120,
    onOrderEvent(event, at) {
      events.set(event === 'pickup' ? 'pickupEvent' : 'deliveryEvent', { at });
    },
  });
  return {
    ...result, events, closure, changes: fleet.routeChanges(),
    distance: Math.hypot(bike.x - target.x, bike.y - target.y), speed: bike.speed,
  };
}

export function bots(report: Report) {
  const low = deliver(0);
  const high = deliver(1);
  const detour = deliver(1, true);
  assert([low, high, detour].every(({ pickups, deliveries }) => pickups === 1 && deliveries === 1),
    'Paket alınmadı veya teslim edilmedi.');
  report.section('Teslimat zaman çizelgesi', `Takım ${TEAM} · Hedef #${TARGET} · Tohum ${SEED} · Gerçek motosiklet fiziği`);
  report.table(['Olay', 'Beceri 0', 'Beceri 1', 'Beceri 1  Gaz / fren / yön'], EVENTS.map(([key, label]) => {
    const lowEvent = low.events.get(key);
    const highEvent = high.events.get(key);
    const control = highEvent?.control;
    return [
      label, lowEvent ? seconds(lowEvent.at) : '—', highEvent ? seconds(highEvent.at) : '—',
      control ? [control.throttle, control.brake, control.steer].map((value) => decimal(value)).join(' / ') : '—',
    ];
  }), 0);
  report.section('Teslim anındaki ölçümler', `Paket kuralı · Hedefe en çok ${DELIVERY_RADIUS_M} m · Hız ${decimal(STOP_SPEED_MPS, 1)} m/s altında`);
  const longest = Math.max(low.seconds, high.seconds, detour.seconds);
  report.table(['Girdi', 'Süre sn', 'Mesafe m', 'Hız m/s', 'Süre'], [
    { label: 'Beceri 0', ...low },
    { label: 'Beceri 1', ...high },
    { label: 'Beceri 1 + kapanma', ...detour },
  ].map((result) => [
    result.label, decimal(result.seconds), decimal(result.distance), decimal(result.speed), bar(result.seconds, longest),
  ]));

  const closure = detour.closure;
  assert(high.seconds < low.seconds, 'Beceri 1 aynı teslimatı daha kısa sürede tamamlamadı.');
  assert(closure?.after && closure.before.includes(CLOSED_ROAD) && !closure.after.includes(CLOSED_ROAD) && detour.changes > 0,
    'Bot kapanan yolu rotasından çıkaramadı.');
  report.section('Teslimat sırasında yol kapatma', `Beceri 1 · ${seconds(closure.at)} anında yol #${CLOSED_ROAD} kapatılıyor`);
  report.table(['Durum', 'Botun planladığı yollar'], [
    ['Kapanmadan önce', closure.before.join(' → ')],
    ['Sonraki tik', closure.after.join(' → ')],
  ]);
  report.note(`Yeniden planlama sayacı ${detour.changes} · Teslimat ${seconds(detour.seconds)}`);
  return `Beceri 0 → 1 · Süre ${decimal(low.seconds)} → ${seconds(high.seconds)} · Yol kapalıyken teslimat tamam`;
}
