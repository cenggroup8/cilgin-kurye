import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { obstacleShapes } from '../src/physics/collide/obstacles.js';
import { cityWorld, worldObstacles, type WorldPlan } from '../src/physics/index.js';
import { BotFleet, type BotCityPlan } from '../src/traffic/bots/botDriver.js';
import type { ContractObstacle } from '../src/traffic/npc/contract.js';
import { NpcTraffic } from '../src/traffic/npc/index.js';
import { RoutePlanner } from '../src/traffic/routes/routePlanner.js';
import { run } from './traffic/npc/helpers.js';

const plan = JSON.parse(readFileSync(new URL('../../contracts/city_plan.json', import.meta.url), 'utf8')) as WorldPlan & BotCityPlan;
const world = cityWorld(plan);
const graph = world.graph!;
/** Road 6 runs east from node 7 (100, 100) to node 8; road 0 starts at the corner of the city, node 0. */
const at = (type: ContractObstacle['type'], segment = 6, pos = 0) => worldObstacles(world, [{ id: 1, type, segment, lane: 0, pos }]);

describe('an obstacle on a whole junction', () => {
  it('stands on every road of the junction, whichever road names it', () => {
    const roads = (list: ReturnType<typeof at>) => list.map((o) => o.roadId).sort();
    expect(at('road_work')).toHaveLength(4);
    expect(at('road_work').every((o) => o.nodeId === 7)).toBe(true);
    expect(roads(at('road_work', 5, 1))).toEqual(roads(at('road_work')));
    expect(at('road_work', 0)).toHaveLength(2);
    expect(at('road_work', 6, 0.01)).toHaveLength(1); // beside it: an obstacle on the road
  });

  it('is one solid block from building to building; a puddle is not solid', () => {
    const [shape, ...more] = obstacleShapes(at('road_work'), graph);
    expect(more).toEqual([]);
    expect(shape.box).toMatchObject({ x: 100, y: -100, length: 20, width: 20 });
    expect(obstacleShapes(at('accident'), graph)).toHaveLength(1);
    expect(obstacleShapes(at('puddle'), graph)).toEqual([]);
  });

  it('at the edge of the city it pushes a rider to a road, not to the outer wall', () => {
    const { box } = obstacleShapes(at('road_work', 0), graph)[0];
    expect(box.x + box.length / 2).toBeCloseTo(10);
    expect(box.y - box.width / 2).toBeCloseTo(-10);
    expect(box.x - box.length / 2).toBeLessThan(-30);
    expect(box.y + box.width / 2).toBeGreaterThan(30);
  });

  it('a puddle makes all of the junction slippery, and not the sidewalk', () => {
    const scene = { obstacles: at('puddle'), quake: null };
    const grip = (x: number, y: number) => world.surfaceAt(x, y, world.params, scene).grip;
    for (const [dx, dy] of [[0, 0], [6.9, 6.9], [-6.9, 6.9], [6.9, -6.9], [-6.9, -6.9]]) expect(grip(100 + dx, -100 + dy)).toBeLessThan(world.params.grip);
    expect(grip(108, -108)).toBe(world.params.grip);
  });

  it('routes go round a closed junction, and its roads stay open', () => {
    const planner = new RoutePlanner(plan);
    const through = (ids: number[]) => ids.slice(0, -1).some((id) => graph.edges[id].to === 7);
    expect(through(planner.route(6, 8)!.edgeIds)).toBe(true);
    for (const type of ['road_work', 'accident'] as const) {
      planner.update([]);
      expect(planner.update(at(type))).toBe(true);
      const round = planner.route(6, 8)!;
      expect(round).not.toBeNull();
      expect(through(round.edgeIds)).toBe(false);
      expect(planner.route(8, 7)).not.toBeNull();
      expect(Object.values(planner.travelTimes()[0].times_s)).not.toContain(null);
    }
    // the junction of a store: the team still gets out
    planner.update(at('road_work', 0));
    expect(Object.values(planner.travelTimes()[0].times_s)).not.toContain(null);
  });

  it('a bot sees a barrier at that end of each road, in both directions', () => {
    const fleet = new BotFleet(plan);
    fleet.update(at('road_work'));
    for (const e of graph.edges) {
      const length = fleet.frames[e.id].length;
      expect(fleet.barrierBetween(e.id, length - 1, length), `end of ${e.id}`).toBe(e.to === 7);
      expect(fleet.barrierBetween(e.id, 0, 1), `start of ${e.id}`).toBe(e.from === 7);
    }
    fleet.update(at('puddle'));
    expect(graph.edges.some((e) => fleet.barrierBetween(e.id, 0, 86))).toBe(false);
  });

  it('no NPC car drives through a closed junction', () => {
    for (const type of ['road_work', 'accident'] as const) {
      const t = new NpcTraffic(graph, { seed: 3, params: { carCount: 60 } });
      run(t, 10 * 30);
      const obstacles = at(type);
      run(t, 5 * 30, () => ({ obstacles })); // the cars that were already in it leave
      let inside = 0;
      run(t, 40 * 30, () => ({ obstacles }), (out) => {
        inside += out.cars.filter((c) => c.speed > 0.5 && Math.abs(c.x - 100) < 6 && Math.abs(c.y + 100) < 6).length;
      });
      expect(inside, type).toBe(0);
    }
  });

  it('heavy traffic comes on all of its roads', () => {
    const t = new NpcTraffic(graph, { seed: 3, params: { carCount: 0 } });
    const out = run(t, 10 * 30, () => ({ obstacles: at('heavy_traffic') }));
    const roads = new Set(out.cars.filter((c) => c.edgeId !== null).map((c) => graph.edges[c.edgeId!].roadId));
    expect([...roads].sort((a, b) => a - b)).toEqual(at('heavy_traffic').map((o) => o.roadId).sort((a, b) => a - b));
  });
});
