import { describe, expect, it } from 'vitest';
import plan from '../../../contracts/city_plan.json' with { type: 'json' };
import { OUTER_WALL_MARGIN_M } from '../../src/physics/collide/constants.js';
import { CITY_STAGES, addBike, cityWorld, stepPhysics, worldCars, worldObstacles, worldQuake, type WorldPlan } from '../../src/physics/index.js';

const city = plan as unknown as WorldPlan;

describe('city world', () => {
  it('takes buildings, the outer wall and the road graph from contracts/city_plan.json', () => {
    const world = cityWorld(city);
    expect(world.buildings).toHaveLength(city.buildings.length);
    expect(world.bounds).toEqual({ minX: 0, maxX: 500, minY: -500, maxY: 0 });
    expect(world.graph?.nodes).toHaveLength(36);
    const [x, z] = city.buildings[0]!.footprint[0]!;
    expect(world.buildings[0]![0]).toEqual({ x, y: -z });
  });

  it('turns M1 obstacles, NPC cars and the quake into physics shapes (y = -z)', () => {
    const world = cityWorld(city);
    expect(worldObstacles(world, [{ id: 1, type: 'road_work', segment: 1, lane: 0, pos: 0.5 }])).toHaveLength(1);
    const [car] = worldCars([{ id: 4, x: 50, z: 3.5, heading: 90, length: 5, width: 2 }]);
    expect(car).toMatchObject({ id: 4, x: 50, y: -3.5, heading: 0, state: 'driving' });
    expect(worldQuake({ centerX: 120, centerZ: 7, radius: 80, magnitude: 6 })).toEqual({ x: 120, y: -7, radius: 80, strength: 6 });
    expect(worldQuake(null)).toBeNull();
  });

  it('stops a motorcycle at the outer wall', () => {
    const world = cityWorld(city);
    addBike(world, 0, { x: 30, y: -1.75, heading: Math.PI / 2 });
    for (let tick = 0; tick < 90; tick++) {
      stepPhysics(world, {
        tick, dt: 1 / 30, bikes: [{ player: 0, speedFactor: 1, control: { seq: tick + 1, throttle: 1, brake: 0, steer: 0 } }],
        obstacles: [], npcCars: [], quake: null, fall: [], standUp: [],
      }, CITY_STAGES);
    }
    expect(world.bikes.get(0)!.y).toBeLessThan(OUTER_WALL_MARGIN_M);
    expect(world.bikes.get(0)!.y).toBeGreaterThan(OUTER_WALL_MARGIN_M - 1);
  });
});
