import { hud } from './hud.ts';
import { controls } from './controls.ts';
import { network } from './network.ts';
import { prediction } from './prediction.ts';
import { scene } from './scene.ts';

export interface Example {
  label: string;
  input: object;
  output: object;
}

export interface Scenario {
  title: string;
  run(): Example[] | Promise<Example[]>;
}

export type Result = { title: string } & (
  { examples: Example[]; error?: never } | { error: string; examples?: never }
);

const scenarios = [hud, controls, network, prediction, scene];

export function runScenarios(): Promise<Result[]> {
  return Promise.all(scenarios.map(async ({ title, run }) => {
    try {
      return { title, examples: await run() };
    } catch (error) {
      return { title, error: error instanceof Error ? error.message : String(error) };
    }
  }));
}
