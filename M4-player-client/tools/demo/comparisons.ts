import { githubKaynak, olcum, sayi, senaryoMotoru, type Alan, type Senaryo } from '../../../demos/ortak/senaryo.ts';
import { scenarios, type Example } from './scenarios.ts';

type Scenario = (typeof scenarios)[number];
type Input = Omit<Alan, 'ad'> & { min: number; max: number };

function comparison(
  scenario: Scenario,
  soru: string,
  sahte: string,
  input: Input,
  outputSources: Readonly<Record<string, string>>,
  example = 0,
): Senaryo<void> {
  const { min, max, ...alan } = input;
  return {
    id: scenario.name, ad: scenario.title, parca: scenario.code, soru, sahte: [sahte],
    alanlar: [{ ad: 'value', ...alan }],
    async calistir(_, { value }) {
      const result: Example = (await scenario.run(sayi(value, min, max, true)))[example]!;
      const girdi = Object.entries(result.input).map(([ad, deger]) => `${ad} = ${deger}`).join(' · ');
      const cikti = Object.fromEntries<[string | number, string]>(
        Object.entries(result.output).map(([ad, deger]) => [ad, [deger, outputSources[ad]]]),
      );
      return olcum(girdi, result.steps, cikti, result.label);
    },
  };
}

const [hud, controls, network, prediction, scene] = scenarios;
const kaynak = (dosya: string, tanim: string) => githubKaynak(`M4-player-client/src/${dosya}.ts`, tanim);
const oyunDurumu = kaynak('game-state', 'export function readGameState(');
const kontrolAdimi = kaynak('controls/controls', 'step(dt:');
const pedal = kaynak('controls/controls', 'private target(');
const agOlayi = kaynak('net/client', 'private onMessage(');
const onay = kaynak('predict/bike-predictor', 'onServerState(server:');
const engeller = kaynak('scene/obstacles', 'update(list:');

export const m4Senaryolari = senaryoMotoru([
  comparison(hud, 'Sunucudan gelen geri sayım tikleri ekranda nasıl görünür?',
    'Sunucu geri sayımda. Aynı sürücü ve aynı maç bilgisi kullanılır.',
    { etiket: 'Kalan geri sayım tiki', a: 90, b: 30, min: 1, max: 300, kaynak: oyunDurumu }, {
      'Açılan ekran': kaynak('screens/screen-manager', 'onPhase(phase:'),
      'Sayaç': kaynak('screens/countdown-model', 'export function countdownText('),
      'Takım puanı': kaynak('screens/hud/hud-source', 'export function toHudFrame('),
      'Pusula açısı': kaynak('screens/hud/compass-model', 'export function compassAngle('),
    }),
  comparison(controls, 'Sağa dönüş tuşu tutuldukça yön komutu ne kadar büyür?',
    'Gaz ve sağ tuşu aynı anda basılı. Kontrol adımı 1/30 saniye.',
    { etiket: 'Tuşların basılı kaldığı tik', a: 1, b: 15, min: 1, max: 90, kaynak: kontrolAdimi }, {
      'Kontrol numarası (seq)': kaynak('controls/controls', 'publish():'),
      'Gaz (throttle)': pedal,
      'Fren (brake)': pedal,
      'Yön (steer)': kontrolAdimi,
    }),
  comparison(network, 'Oyun kodu telefonun katılımını nasıl etkiler?',
    'Sabit kodlu WebSocket test sunucusu, Kurye adı ve Götür takımı.',
    { etiket: 'Girilen oyun kodu', a: 111111, b: 123456, min: 0, max: 999999, kaynak: kaynak('net/client', 'hello(name:') }, {
      'Alınan olay': githubKaynak('M4-player-client/tools/demo/network.ts', 'async function attempt('),
      'Ret nedeni': kaynak('net/client', 'private onClosed('),
      'Atanan takım': agOlayi,
      'Takım rengi': agOlayi,
    }),
  comparison(prediction, 'Sunucu daha çok kontrolü onaylayınca kaç kontrolün tekrarlanması gerekir?',
    '30 tam gaz kontrolü, yerel şehir haritası ve taklit sunucu sürüşü.',
    { etiket: 'Sunucunun onayladığı son kontrol', a: 10, b: 20, min: 0, max: 30, kaynak: onay }, {
      'Yeniden uygulanan kontrol': onay,
      'Çizilen konum': kaynak('predict/bike-predictor', 'pose(): BikePose'),
    }, 1),
  comparison(scene, 'Aynı kayıtta yol engelleri açıldığında hangi 3B nesneler çizilir?',
    'Aynı yerel şehir planı ve oyunun 31. saniyesindeki kayıt kullanılır.',
    { etiket: 'Yol engelleri (0 kapalı, 1 açık)', a: 0, b: 1, min: 0, max: 1,
      kaynak: githubKaynak('M4-player-client/test/fake-server/recording.ts', 'export function recordedState(') }, {
      'Koni': engeller,
      'Bariyer': engeller,
      'Kaza aracı': engeller,
      'Su birikintisi': engeller,
      'Çizilen trafik aracı': kaynak('scene/cars', 'update(cars:'),
    }),
]);
