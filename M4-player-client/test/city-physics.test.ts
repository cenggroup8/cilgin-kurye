import assert from 'node:assert/strict';
import { test } from 'node:test';
import plan from '../assets/city_plan.json' with { type: 'json' };
import { OUTER_WALL_MARGIN_M } from '../src/physics-model/physics/collide/constants.ts';
import {
  CITY_STAGES, addBike, cityWorld, stepPhysics, worldCars, worldObstacles, worldQuake,
} from '../src/physics-model/physics/index.ts';

test('the local city plan supplies buildings, the outer wall and the road graph', () => {
  const world = cityWorld(plan);
  const [x, z] = plan.buildings[0].footprint[0];
  assert.equal(world.buildings.length, plan.buildings.length);
  assert.deepEqual(world.bounds, { minX: 0, maxX: 500, minY: -500, maxY: 0 });
  assert.equal(world.graph?.nodes.length, 36);
  assert.deepEqual(world.buildings[0][0], { x, y: -z });
});

test('game state obstacles, cars and quakes are converted to local physics coordinates', () => {
  const world = cityWorld(plan);
  assert.equal(worldObstacles(world, [{ id: 1, type: 'road_work', segment: 1, lane: 0, pos: 0.5 }]).length, 1);
  const [car] = worldCars([{ id: 4, x: 50, z: 3.5, heading: 90, length: 5, width: 2 }]);
  assert.deepEqual(car, {
    id: 4, x: 50, y: -3.5, heading: 0, speed: 0, edgeId: null, lane: 0, length: 5, width: 2, state: 'driving',
  });
  assert.deepEqual(worldQuake({ centerX: 120, centerZ: 7, radius: 80, magnitude: 6 }), {
    x: 120, y: -7, radius: 80, strength: 6,
  });
  assert.equal(worldQuake(null), null);
});

test('the outer wall stops the motorcycle', () => {
  const world = cityWorld(plan);
  addBike(world, 0, { x: 30, y: -1.75, heading: Math.PI / 2 });
  for (let tick = 0; tick < 90; tick++) {
    stepPhysics(world, {
      tick, dt: 1 / 30, bikes: [{ player: 0, speedFactor: 1, control: { seq: tick + 1, throttle: 1, brake: 0, steer: 0 } }],
      obstacles: [], npcCars: [], quake: null, fall: [], standUp: [],
    }, CITY_STAGES);
  }
  const { y } = world.bikes.get(0)!;
  assert.ok(y < OUTER_WALL_MARGIN_M && y > OUTER_WALL_MARGIN_M - 1);
});
