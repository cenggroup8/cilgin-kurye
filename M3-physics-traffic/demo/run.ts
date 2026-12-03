import { createInterface } from 'node:readline/promises';
import { bots } from './bots.js';
import { collisions } from './collisions.js';
import { drive } from './drive.js';
import { npc } from './npc.js';
import { failure, success, title } from './report.js';
import { routes } from './routes.js';

const scenarios = [
  { name: 'drive', code: 'M3-1', title: 'Sürüş ve istemci tahmini', run: drive },
  { name: 'collisions', code: 'M3-2', title: 'Çarpışma ve yol koşulları', run: collisions },
  { name: 'routes', code: 'M3-3', title: 'Rota ve varış süresi', run: routes },
  { name: 'npc', code: 'M3-4', title: 'NPC trafiği', run: npc },
  { name: 'bots', code: 'M3-5', title: 'Kurye botu ve teslimat', run: bots },
];

const args = process.argv.slice(2);
const step = args[0] === '--step';
if (step) args.shift();
const [name, ...extra] = args;
const selected = name === undefined ? scenarios : scenarios.filter((scenario) => scenario.name === name);

if (extra.length > 0 || selected.length === 0) {
  console.error(`Kullanım  npm run demo -- [--step] [${scenarios.map((scenario) => scenario.name).join('|')}]`);
  process.exitCode = 1;
} else {
  const input = step && selected.length > 1 && process.stdin.isTTY && process.stdout.isTTY
    ? createInterface({ input: process.stdin, terminal: false })
    : undefined;
  let lines = input?.[Symbol.asyncIterator]();
  const results: { code: string; takeaway?: string }[] = [];
  console.log(`\n${title('ÇILGIN KURYE  /  M3 FİZİK, TRAFİK VE YAPAY ZEKÂ')}`);
  console.log('Yerel test verisi · Sabit tohum · 30 tik/sn');

  try {
    for (const [index, scenario] of selected.entries()) {
      console.log(`\n${title(`${scenario.code}   ${scenario.title}`)}`);
      console.log('─'.repeat(68));
      try {
        const takeaway = scenario.run();
        console.log(`\n  ${success('GEÇTİ')}  ${takeaway}`);
        results.push({ code: scenario.code, takeaway });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`\n  ${failure('BAŞARISIZ')}  ${message}`);
        results.push({ code: scenario.code });
      }
      if (lines && index + 1 < selected.length) {
        process.stdout.write(`\n  Enter → ${selected[index + 1].title} `);
        if ((await lines.next()).done) lines = undefined;
      }
    }
  } finally {
    input?.close();
  }

  const passed = results.filter(({ takeaway }) => takeaway !== undefined).length;
  if (selected.length > 1) {
    console.log(`\n${title('SUNUM ÖZETİ')}`);
    for (const { code, takeaway } of results) {
      console.log(`  ${code}  ${takeaway ?? failure('Başarısız')}`);
    }
  }
  console.log(`\nM3 · ${passed}/${selected.length} senaryo başarılı`);
  if (passed !== selected.length) process.exitCode = 1;
}
