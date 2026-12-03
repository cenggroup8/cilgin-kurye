import { readFileSync } from 'node:fs';
import { RoutePlanner } from '../src/traffic/routes/routePlanner.js';

const file = process.argv[2] ?? new URL('../test/fakes/city_plan.json', import.meta.url);
const planner = new RoutePlanner(JSON.parse(readFileSync(file, 'utf8')));
console.log(JSON.stringify(planner.travelTimes(), null, 2));
