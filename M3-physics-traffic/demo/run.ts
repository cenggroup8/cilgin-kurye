import { bots } from './bots.js';
import { collisions } from './collisions.js';
import { drive } from './drive.js';
import { npc } from './npc.js';
import { routes } from './routes.js';

const scenarios = [
  { name: 'drive', title: 'Sürüş ve istemci tahmini', run: drive },
  { name: 'collisions', title: 'Çarpışma ve yol koşulları', run: collisions },
  { name: 'routes', title: 'Rota ve varış süresi', run: routes },
  { name: 'npc', title: 'NPC trafiği', run: npc },
  { name: 'bots', title: 'Kurye botu ve teslimat', run: bots },
];

const [name, ...extra] = process.argv.slice(2);
const selected = name === undefined ? scenarios : scenarios.filter((scenario) => scenario.name === name);

if (extra.length > 0 || selected.length === 0) {
  console.error(`Kullanım  npm run demo [-- ${scenarios.map((scenario) => scenario.name).join('|')}]`);
  process.exitCode = 1;
} else {
  let passed = 0;
  for (const scenario of selected) {
    console.log(`\nM3 · ${scenario.title}`);
    try {
      scenario.run();
      console.log('Sonuç  BAŞARILI');
      passed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Sonuç  BAŞARISIZ · ${message}`);
    }
  }
  console.log(`\nM3 · ${passed}/${selected.length} senaryo başarılı`);
  if (passed !== selected.length) process.exitCode = 1;
}
