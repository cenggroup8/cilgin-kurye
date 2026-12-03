import { runScenarios } from './scenarios.ts';

for (const result of await runScenarios()) {
  console.log(`\n${result.title}`);
  if ('error' in result) {
    console.error(`Hata: ${result.error}`);
    process.exitCode = 1;
    continue;
  }
  for (const { label, input, output } of result.examples) {
    console.log(label);
    console.log('  Girdi ', JSON.stringify(input));
    console.log('  Çıktı ', JSON.stringify(output));
  }
}
