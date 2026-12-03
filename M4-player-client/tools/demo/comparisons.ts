import { olcum, sayi, senaryoMotoru, type Alan, type Senaryo } from '../../../demos/ortak/senaryo.ts';
import { scenarios, type Example } from './scenarios.ts';

type Scenario = (typeof scenarios)[number];
type Input = Omit<Alan, 'ad'> & { min: number; max: number };

function comparison(
  scenario: Scenario,
  soru: string,
  sahte: string,
  input: Input,
  example = 0,
): Senaryo<void> {
  const { min, max, ...alan } = input;
  return {
    id: scenario.name, ad: scenario.title, parca: scenario.code, soru, sahte: [sahte],
    alanlar: [{ ad: 'value', ...alan }],
    async calistir(_, { value }) {
      const result: Example = (await scenario.run(sayi(value, min, max, true)))[example]!;
      const girdi = Object.entries(result.input).map(([ad, deger]) => `${ad} = ${deger}`).join(' · ');
      return olcum(girdi, result.steps, result.output, result.label);
    },
  };
}

const [hud, controls, network, prediction, scene] = scenarios;
export const m4Senaryolari = senaryoMotoru([
  comparison(hud, 'Sunucudan gelen geri sayım tikleri ekranda nasıl görünür?',
    'Sunucu geri sayımda. Aynı sürücü ve aynı maç bilgisi kullanılır.',
    { etiket: 'Kalan geri sayım tiki', a: 90, b: 30, min: 1, max: 300 }),
  comparison(controls, 'Sağa dönüş tuşu tutuldukça yön komutu ne kadar büyür?',
    'Gaz ve sağ tuşu aynı anda basılı. Kontrol adımı 1/30 saniye.',
    { etiket: 'Tuşların basılı kaldığı tik', a: 1, b: 15, min: 1, max: 90 }),
  comparison(network, 'Oyun kodu telefonun katılımını nasıl etkiler?',
    'Sabit kodlu WebSocket test sunucusu, Kurye adı ve mor takım.',
    { etiket: 'Girilen oyun kodu', a: 111111, b: 123456, min: 0, max: 999999 }),
  comparison(prediction, 'Sunucu daha çok kontrolü onaylayınca kaç kontrolün tekrarlanması gerekir?',
    '30 tam gaz kontrolü, yerel şehir haritası ve taklit sunucu sürüşü.',
    { etiket: 'Sunucunun onayladığı son kontrol', a: 10, b: 20, min: 0, max: 30 }, 1),
  comparison(scene, 'Aynı kayıtta yol engelleri açıldığında hangi 3B nesneler çizilir?',
    'Aynı yerel şehir planı ve oyunun 31. saniyesindeki kayıt kullanılır.',
    { etiket: 'Yol engelleri (0 kapalı, 1 açık)', a: 0, b: 1, min: 0, max: 1 }),
]);
