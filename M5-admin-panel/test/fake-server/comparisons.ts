import { createServer } from 'node:http';
import { githubKaynak, olcum, sayi, senaryoMotoru, type Alan, type Senaryo } from '../../../demos/ortak/senaryo.ts';
import { checkValue, serverError } from '../../src/params/paramModel.ts';
import { attachFakeServer, METRICS_MS, type FakeServer } from './fakeServer.ts';

type Scenario = Senaryo<FakeServer>;

function comparison(
  id: string, ad: string, soru: string, alan: Alan, run: Scenario['calistir'],
): Senaryo<void> {
  return {
    id, ad, soru, parca: 'M5',
    sahte: ['Sabit tohumlu M5 demo sunucusu. Her koşu aynı maç durumundan başlar.'],
    alanlar: [alan],
    async calistir(_, values) {
      const fake = attachFakeServer(createServer(), { seed: 396, phase: 'playing', autoplay: false, now: () => 0 });
      try {
        return await run(fake, values);
      } finally {
        fake.close();
      }
    },
  };
}

const cevap = ({ ok, error }: ReturnType<FakeServer['command']>) => ok ? 'Kabul edildi' : serverError(error ?? '');
const penalty = 'game.penalty_s';
const player = 2;
const fakeKaynak = (tanim: string) => githubKaynak('M5-admin-panel/test/fake-server/fakeServer.ts', tanim);
const degerKontrolu = githubKaynak('M5-admin-panel/src/params/paramModel.ts', 'export function checkValue(');
const paramKomutu = fakeKaynak("case 'param_set':");
const depremKomutu = fakeKaynak('if (!num(a.mag,');
const depremDurumu = fakeKaynak('function startQuake(');
const yolKomutu = fakeKaynak("case 'road_close':");
const tahtaBaglantisi = fakeKaynak('setBoardConnected(connected:');

export const m5Senaryolari = senaryoMotoru([
  comparison('param', 'Parametre sınırı', 'Ceza süresi sınır dışında girilirse panel ne yapar?',
    { ad: 'value', etiket: 'Ceza süresi (s)', a: 6, b: 99, kaynak: degerKontrolu },
    (fake, { value }) => {
      const param = fake.param(penalty)!;
      const check = checkValue(param, String(value));
      const reply = check.ok ? cevap(fake.command('param_set', { name: penalty, value: check.value })) : check.error;
      return olcum(`${penalty} = ${value}`, ['checkValue()', ...(check.ok ? ['param_set'] : [])], {
        'Komut gönderildi': [check.ok ? 'Evet' : 'Hayır', degerKontrolu],
        'Sonuç': [reply, degerKontrolu],
        'Paneldeki değer (s)': [fake.param(penalty)!.value, paramKomutu],
      }, reply);
    }),
  comparison('network', 'Ağ gecikmesi', 'Tek yönlü gecikme ölçülen oyuncu pingini nasıl etkiler?',
    { ad: 'delay', etiket: 'Yükleme gecikmesi (ms)', a: 0, b: 75, kaynak: paramKomutu },
    (fake, { delay }) => {
      const reply = fake.command('param_set', { name: `net.${player}.up.delay_ms`, value: delay });
      fake.step(METRICS_MS);
      const ping = fake.snapshot().metrics.find(({ name }) => name === `net.${player}.ping_ms`);
      return olcum(`Oyuncu ${player + 1}, yükleme gecikmesi ${delay} ms`, ['param_set', 'metrics'], {
        'Sunucu cevabı': [cevap(reply), paramKomutu],
        'Ölçülen ping (ms)': [ping?.value.toFixed(1) ?? 'Ölçüm yok', fakeKaynak('function measure(')],
      }, cevap(reply));
    }),
  comparison('quake', 'Deprem bölgesi', 'Bölge seçimi panelin aldığı deprem durumunu nasıl değiştirir?',
    { ad: 'zone', etiket: 'Bölge (−1 tüm tahta, 0–8 kareler)', a: -1, b: 4, kaynak: depremKomutu },
    (fake, { zone }) => {
      const reply = fake.command('quake', { mag: 6, zone });
      const { quake } = fake.snapshot().board;
      return olcum(`Büyüklük 6, bölge ${zone}`, ['quake', 'snapshot.board.quake'], {
        'Sunucu cevabı': [cevap(reply), depremKomutu],
        'Paneldeki bölge': [quake?.zone === -1 ? 'Tüm tahta' : quake?.zone ?? '–', depremDurumu],
        'Büyüklük': [quake?.mag ?? '–', depremDurumu],
      }, cevap(reply));
    }),
  comparison('road', 'Yol kapatma', 'Var olmayan bir yol kapatılmaya çalışılırsa harita nasıl etkilenir?',
    { ad: 'segment', etiket: 'Yol numarası', a: 12, b: 60, kaynak: yolKomutu },
    (fake, { segment }) => {
      const reply = fake.command('road_close', { segment });
      const { obstacles } = fake.snapshot().state;
      return olcum(`Yol ${segment}`, ['road_close', 'snapshot.state.obstacles'], {
        'Sunucu cevabı': [cevap(reply), yolKomutu],
        'Haritadaki engel sayısı': [obstacles.length, yolKomutu],
        'Kapatılan yol': [obstacles[0]?.segment ?? '–', yolKomutu],
      }, cevap(reply));
    }),
  comparison('board', 'Tahta bağlantısı', 'Bağlantı değişince panel hangi tahta durumunu alır?',
    { ad: 'connected', etiket: 'Bağlantı (0 kapalı, 1 açık)', a: 1, b: 0, kaynak: tahtaBaglantisi },
    (fake, { connected }) => {
      fake.setBoardConnected(sayi(connected, 0, 1, true) === 1);
      const { board, events } = fake.snapshot();
      const durum = board.connected ? 'Tahta bağlı' : 'Tahta bağlı değil';
      return olcum(`Bağlantı ${connected}`, ['setBoardConnected()', 'snapshot.board'], {
        'Paneldeki tahta durumu': [durum, tahtaBaglantisi],
        'Son olay': [events.at(-1)?.message ?? '–', tahtaBaglantisi],
      }, durum);
    }),
]);
