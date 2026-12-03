import { bots } from './bots.js';
import { collisions } from './collisions.js';
import { drive } from './drive.js';
import { npc } from './npc.js';
import { createReport, type Report } from './report.js';
import { routes } from './routes.js';

export const scenarios = [
  { name: 'drive', code: 'M3-1', title: 'Sürüş ve istemci tahmini', functions: ['stepPhysics()', 'Predictor.onServerState()'], run: drive },
  { name: 'collisions', code: 'M3-2', title: 'Çarpışma ve yol koşulları', functions: ['stepPhysics()'], run: collisions },
  { name: 'routes', code: 'M3-3', title: 'Rota ve varış süresi', functions: ['RoutePlanner.routeToCandidate()', 'RoutePlanner.travelTimes()'], run: routes },
  { name: 'npc', code: 'M3-4', title: 'NPC trafiği', functions: ['NpcTraffic.step()', 'roadSpeeds()'], run: npc },
  { name: 'bots', code: 'M3-5', title: 'Kurye botu ve teslimat', functions: ['BotDriver.tick()', 'BotFleet.update()', 'stepPhysics()'], run: bots },
] satisfies { name: string; code: string; title: string; functions: string[]; run: (report: Report) => string }[];

export function runScenario(scenario: (typeof scenarios)[number]) {
  const report = createReport();
  try {
    const takeaway = scenario.run(report);
    return { blocks: report.blocks, takeaway, ok: true as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { blocks: report.blocks, message, ok: false as const };
  }
}
