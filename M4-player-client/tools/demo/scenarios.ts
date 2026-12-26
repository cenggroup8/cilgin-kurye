import { hud } from './hud.ts';
import { controls } from './controls.ts';
import { network } from './network.ts';
import { prediction } from './prediction.ts';
import { scene } from './scene.ts';

export interface Example {
  label: string;
  steps: string[];
  input: Record<string, string | number>;
  output: Record<string, string | number>;
}

export interface Scenario {
  title: string;
  run(input?: number): Example[] | Promise<Example[]>;
}

export const scenarios = [
  { name: 'hud', code: 'M4-1', ...hud,
    functions: ['readGameState()', 'ScreenManager.onPhase()', 'compassAngle()'],
    takeaway: 'Oyun başlayınca geri sayım sürüş ekranına geçer, maç süresi, puan ve pusula güncellenir.' },
  { name: 'controls', code: 'M4-2', ...controls,
    functions: ['Controls.set()', 'Controls.step()'],
    takeaway: 'Gaz ve sağ dönüşte throttle ve steer 1 olur. Yalnız fren basılıyken brake 1, gaz ve yön 0 olur.' },
  { name: 'network', code: 'M4-3', ...network,
    functions: ['NetClient.hello()', 'NetClient.join()'],
    takeaway: 'Hatalı kod reddedilir. Doğru kodla bağlanan oyuncu seçtiği Götür takımına katılır.' },
  { name: 'prediction', code: 'M4-4', ...prediction,
    functions: ['BikePredictor.track()', 'BikePredictor.onServerState()'],
    takeaway: 'Sunucu ilk 20 kontrolü onaylayınca kalan 10 kontrol yeniden uygulanır. Çizilen konum sıçramaz.' },
  { name: 'scene', code: 'M4-5', ...scene,
    functions: ['readGameState()', 'ObstacleLayer.update()', 'CarLayer.update()'],
    takeaway: 'Yol engelleri koni, bariyer, kaza aracı ve su birikintisi olarak sahneye eklenir.' },
];

type DemoScenario = (typeof scenarios)[number];

function formatFields(heading: string, fields: Example['input']) {
  const entries = Object.entries(fields);
  const width = Math.max(...entries.map(([label]) => label.length));
  return [`    ${heading}`, ...entries.map(([label, value]) => `      ${label.padEnd(width)}  ${value}`)];
}

export async function runScenario(scenario: DemoScenario, source?: 'Web') {
  const prefix = `${source ? source + ' · ' : ''}${scenario.code}   ${scenario.title}`;
  const lines = [`\n${prefix}`, '─'.repeat(68), `  Fonksiyonlar  ${scenario.functions.join(' · ')}`];
  try {
    const examples = await scenario.run();
    for (const { label, steps, input, output } of examples) {
      lines.push(
        `\n  ${label}`,
        ...formatFields('GİRDİ', input),
        '    FONKSİYON AKIŞI',
        ...steps.map((step, i) => `      ${i + 1}. ${step}`),
        ...formatFields('ÖLÇÜLEN ÇIKTI', output),
      );
    }
    console.log([...lines, `\n  GEÇTİ  ${scenario.takeaway}`].join('\n'));
    return { ok: true as const, examples, takeaway: scenario.takeaway };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error([...lines, `\n  BAŞARISIZ  ${message}`].join('\n'));
    return { ok: false as const, examples: [], message };
  }
}
