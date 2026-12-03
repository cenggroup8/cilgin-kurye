import { runScenario, scenarios } from './scenarios.ts';

const name = process.argv[2];
const selected = name ? scenarios.filter((scenario) => scenario.name === name) : scenarios;
if (!selected.length) {
  console.error(`Senaryo seçin: ${scenarios.map((scenario) => scenario.name).join(', ')}`);
  process.exitCode = 1;
}
for (const scenario of selected) {
  if (!(await runScenario(scenario)).ok) process.exitCode = 1;
}
