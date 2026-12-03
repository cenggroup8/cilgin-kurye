import { githubKaynak, olcum, sayi, senaryoMotoru, type Senaryo } from '../../demos/ortak/senaryo.js';
import { RoutePlanner } from '../src/traffic/routes/routePlanner.js';
import { CITY_PLAN } from '../test/fakes/cityPlan.js';
import { deliver } from './bots.js';
import { collision, describeEvents } from './collisions.js';
import { predict } from './drive.js';
import { traffic } from './npc.js';
import { decimal } from './report.js';

const kaynak = (dosya: string, tanim: string) => githubKaynak(`M3-physics-traffic/${dosya}.ts`, tanim);
const tahmin = kaynak('demo/drive', 'export function predict(');
const uzlastirma = kaynak('src/physics/predictor/predictor', 'onServerState(server:');
const carpismayiCoz = kaynak('src/physics/collide/cars-and-bikes', 'function solveAgainstCars(');
const rota = kaynak('src/traffic/routes/routePlanner', 'routeToCandidate(start:');
const trafikOlcumu = kaynak('demo/npc', 'export function traffic(');
const teslimat = kaynak('test/traffic/bots/m1Rules', 'export function runWithM1(');
const botOlcumu = kaynak('demo/bots', 'export function deliver(');

const scenarios: Senaryo<void>[] = [
  {
    id: 'drive', ad: 'Sürüş ve istemci tahmini', parca: 'M3-1',
    soru: 'Sunucu durumu geç ulaşırsa kaç kontrol yeniden uygulanır?',
    sahte: ['Düz sürüş, tam gaz ve 1 m sunucu konumu düzeltmesi.'],
    alanlar: [{ ad: 'delay', etiket: 'Gecikme (tik)', a: 0, b: 4, kaynak: tahmin }],
    calistir(_, { delay }) {
      const result = predict(sayi(delay, 0, 60, true));
      return olcum(`Gecikme ${delay} tik`, ['stepPhysics()', 'Predictor.onServerState()'], {
        'Gecikme (ms)': [result.delayMs, tahmin],
        'Yeniden uygulanan kontrol': [result.replayed, uzlastirma],
        'Düzeltmeden önce hata (m)': [decimal(result.before), tahmin],
        'Düzeltmeden sonra hata (m)': [decimal(result.after), tahmin],
        'Görsel sıçrama (m)': [decimal(result.drawingJump), uzlastirma],
      }, `${result.replayed} kontrol yeniden uygulandı.`);
    },
  },
  {
    id: 'collisions', ad: 'Çarpışma', parca: 'M3-2',
    soru: 'Darbe hızı arttığında sürücü düşer mi?',
    sahte: ['Duran NPC aracı ve çarpışmaya yakın bir motosiklet.'],
    alanlar: [{ ad: 'speed', etiket: 'Giriş hızı (m/s)', a: 4, b: 8, kaynak: kaynak('demo/collisions', 'export function collision(') }],
    calistir(_, { speed }) {
      const result = collision(sayi(speed, 0, 25));
      return olcum(`Giriş hızı ${speed} m/s`, ['stepPhysics()'], {
        'Fizik olayları': [describeEvents(result.events), carpismayiCoz],
        'Düştü': [result.fallen ? 'Evet' : 'Hayır', carpismayiCoz],
        'Düşme eşiği (m/s)': [result.fallSpeed, kaynak('src/physics/collide/fall-judge', 'export function judgeImpact(')],
        'Darbe hızı (m/s)': [result.hit ? decimal(result.hit.impactSpeed) : 'Yok', carpismayiCoz],
        'Son hız (m/s)': [decimal(result.finalSpeed), carpismayiCoz],
      }, describeEvents(result.events));
    },
  },
  {
    id: 'routes', ad: 'Rota ve varış süresi', parca: 'M3-3',
    soru: 'Bir yol yavaşladığında rota değişir mi?',
    sahte: ['M3 test haritası, ilk mağaza ve #1 teslimat hedefi. Hız ölçümü örnek olarak girilir.'],
    alanlar: [{ ad: 'speed', etiket: 'Yol #0 üzerinde ölçülen hız (m/s)', a: 8, b: 3, kaynak: kaynak('src/traffic/routes/routePlanner', 'update(') }],
    calistir(_, { speed }) {
      const planner = new RoutePlanner(CITY_PLAN);
      planner.update([], new Map([[0, sayi(speed, 1, 25)]]));
      const route = planner.routeToCandidate(CITY_PLAN.stores[0].node, 1);
      return olcum(`Yol #0 hızı ${speed} m/s`, ['RoutePlanner.update()', 'RoutePlanner.routeToCandidate()'], {
        'Seçilen yollar': [route?.edgeIds.map((edge) => planner.graph.edges[edge].roadId).join(' → ') ?? 'Rota bulunamadı', rota],
        'Varış süresi (s)': [route ? decimal(route.seconds) : '–', rota],
      }, route ? `Tahmini varış ${decimal(route.seconds)} s.` : 'Rota bulunamadı.');
    },
  },
  {
    id: 'npc', ad: 'NPC trafiği', parca: 'M3-4',
    soru: 'Yoğunluk ayarı araç sayısını ve yol hızını nasıl değiştirir?',
    sahte: ['Sabit tohum, yol #33, 30 temel araç ve 60 simülasyon saniyesi.'],
    alanlar: [{ ad: 'effect', etiket: 'Yoğun trafik etkisi (0–1)', a: 0, b: 0.75, kaynak: kaynak('src/traffic/npc/params', 'export function heavyTrafficFromEffect(') }],
    calistir(_, { effect }) {
      sayi(effect, 0, 1);
      const result = traffic(30, [{ id: 1, type: 'heavyTraffic', roadId: 33 }], effect);
      return olcum(`Yoğun trafik etkisi ${effect}`, ['NpcTraffic.step()', 'roadSpeeds()'], {
        'Şehirdeki araç sayısı': [result.count, trafikOlcumu],
        'Yoldaki en yüksek araç sayısı': [result.peakCarsOnRoad, trafikOlcumu],
        'Ortalama yol hızı (m/s)': [result.mean === null ? 'Ölçüm yok' : decimal(result.mean), trafikOlcumu],
      }, `Simülasyon sonunda ${result.count} NPC var.`);
    },
  },
  {
    id: 'bots', ad: 'Kurye botu ve teslimat', parca: 'M3-5',
    soru: 'Bot becerisi teslimat süresini ne kadar değiştirir?',
    sahte: ['Sabit tohum, #17 hedefi ve paket alıp teslim etmeyi taklit eden M3 test düzeneği.'],
    alanlar: [{ ad: 'skill', etiket: 'Bot becerisi (0–1)', a: 0, b: 1, kaynak: kaynak('src/traffic/bots/skill', 'export function skillFromLevel(') }],
    calistir(_, { skill }) {
      const result = deliver(sayi(skill, 0, 1));
      const pickup = result.events.get('pickupEvent');
      return olcum(`Bot becerisi ${skill}`, ['BotDriver.tick()', 'stepPhysics()'], {
        'Paketi alma zamanı (s)': [pickup ? decimal(pickup.at) : '–', teslimat],
        'Paket teslim edildi': [result.deliveries ? 'Evet' : 'Hayır', teslimat],
        'Teslimat süresi (s)': [result.deliveries ? decimal(result.seconds) : '–', teslimat],
        'Hedefe son mesafe (m)': [decimal(result.distance), botOlcumu],
        'Son hız (m/s)': [decimal(result.speed), botOlcumu],
      }, result.deliveries ? `Paket ${decimal(result.seconds)} saniyede teslim edildi.` : 'Paket 120 saniye içinde teslim edilemedi.');
    },
  },
];

export const m3Senaryolari = senaryoMotoru(scenarios);
