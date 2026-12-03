import assert from 'node:assert/strict';
import { fromContractPoint } from '../src/common/coords.js';
import { addBike, CITY_STAGES, cityWorld, stepPhysics } from '../src/physics/index.js';
import { BotFleet, type BotPhase } from '../src/traffic/bots/index.js';
import { CITY_PLAN } from '../test/fakes/cityPlan.js';
import { candidatePoints, DELIVERY_RADIUS_M, runWithM1, STOP_SPEED_MPS } from '../test/traffic/bots/m1Rules.js';
import { physicsInput, TICK_S } from './physics-input.js';

const TEAM = 0;
const TARGET = 17;
const SEED = 1;
const PHASE: Record<BotPhase, string> = {
  toStore: 'mağazaya git',
  pickup: 'paketi bekle',
  toDelivery: 'teslimat noktasına git',
  deliver: 'teslim etmek için dur',
};

function deliver(skill: number) {
  const world = cityWorld(CITY_PLAN);
  const bot = new BotFleet(CITY_PLAN).addBot(0, TEAM, { skill, seed: SEED });
  const pickup = CITY_PLAN.stores[TEAM].pickup;
  const store = fromContractPoint(pickup.x, pickup.z);
  const bike = addBike(world, 0, { x: store.x - pickup.radius_m - 1, y: store.y, heading: 0 });
  const target = candidatePoints(CITY_PLAN).get(TARGET);
  assert(target, 'Teslimat hedefi şehir planında yok.');
  console.log(`  Girdi  takım=${TEAM}, hedef=${TARGET}, seed=${SEED}, beceri=${skill}, başlangıç=(${bike.x}, ${bike.y}) m`);

  let tick = 0;
  let previousPhase: BotPhase | undefined;
  const result = runWithM1(CITY_PLAN, bot, {
    get x() { return bike.x; },
    get y() { return bike.y; },
    get heading() { return bike.heading; },
    get speed() { return bike.speed; },
    get fallen() { return bike.fallen; },
    step(control) {
      if (bot.phase !== previousPhase) {
        console.log(`  Çıktı  t=${(tick * TICK_S).toFixed(2)} s · ${PHASE[bot.phase]} · seq=${control.seq}, gaz=${control.throttle.toFixed(2)}, fren=${control.brake.toFixed(2)}, steer=${control.steer.toFixed(2)}`);
        previousPhase = bot.phase;
      }
      stepPhysics(world, physicsInput(tick++, { bikes: [{ player: 0, speedFactor: 1, control }] }), CITY_STAGES);
    },
  }, TEAM, [TARGET], {
    maxSeconds: 120,
    onOrderEvent(event, seconds) {
      const point = event === 'pickup' ? store : target;
      const distance = Math.hypot(bike.x - point.x, bike.y - point.y);
      const label = event === 'pickup' ? 'paket alındı' : 'paket teslim edildi';
      console.log(`  Çıktı  t=${seconds.toFixed(2)} s · ${label} · mesafe=${distance.toFixed(2)} m, hız=${bike.speed.toFixed(2)} m/s`);
    },
  });
  assert(result.pickups === 1 && result.deliveries === 1, `Beceri ${skill} ile paket teslim edilemedi.`);
  return result.seconds;
}

export function bots() {
  console.log(`  M3 botu ve şehir fiziği · Yerel teslim kuralı · hedefe ≤${DELIVERY_RADIUS_M} m, hız <${STOP_SPEED_MPS} m/s`);
  const low = deliver(0);
  const high = deliver(1);
  console.log(`  Çıktı  aynı teslimat, beceri 0 → 1 · süre ${low.toFixed(2)} → ${high.toFixed(2)} simülasyon saniyesi`);
  assert(high < low, 'Beceri 1 aynı teslimatı daha kısa sürede tamamlamadı.');
}
