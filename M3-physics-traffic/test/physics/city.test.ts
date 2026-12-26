import { describe, expect, it } from 'vitest';
import { OUTER_WALL_MARGIN_M } from '../../src/physics/collide/constants.js';
import { CITY_STAGES, addBike, cityWorld, stepPhysics, worldCars, worldObstacles, worldQuake } from '../../src/physics/index.js';
import { CITY_PLAN as city } from '../fakes/cityPlan.js';

describe('city world', () => {
  it('takes buildings, the outer wall and the road graph from the city plan', () => {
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

  describe('depots', () => {
    // The local plan of the tests is older than the depots: the four footprints of contracts/city_plan.json.
    const depots = [[10, 8.9, 50, 50], [450, 8.9, 490, 50], [10, 450, 50, 491.1], [450, 450, 490, 491.1]];
    const plan = {
      ...city,
      stores: city.stores.map((s) => {
        const [x0, z0, x1, z1] = depots[s.team]!;
        return { ...s, depot: { footprint: [[x0!, z0!], [x1!, z0!], [x1!, z1!], [x0!, z1!]] } };
      }),
    };
    /** From the road at the open side of the depot of `depot` straight into it, `seconds` long. */
    const rideIn = (depot: number, team: number | undefined, speed: number, seconds = 1.5) => {
      const world = cityWorld(plan);
      const { pickup } = plan.stores[depot]!;
      const west = pickup.x < 250;
      const bike = addBike(world, 0, { x: west ? 2 : 498, y: -pickup.z, heading: west ? 0 : Math.PI }, team);
      bike.speed = speed;
      const events = [];
      for (let tick = 0; tick < seconds * 30; tick++) {
        events.push(...stepPhysics(world, {
          tick, dt: 1 / 30, bikes: [{ player: 0, speedFactor: 1, control: { seq: tick + 1, throttle: 0.3, brake: 0, steer: 0 } }],
          obstacles: [], npcCars: [], quake: null, fall: [], standUp: [],
        }, CITY_STAGES).events);
      }
      return { bike, events, depth: west ? bike.x - 10 : 490 - bike.x };
    };

    it('lets the riders of the own team in and throws all others', () => {
      for (const depot of [0, 1, 2, 3]) {
        for (const team of [0, 1, 2, 3]) {
          const { bike, events, depth } = rideIn(depot, team, 15);
          if (team === depot) {
            expect(depth).toBeGreaterThan(5);
            expect(events).toEqual([]);
          } else {
            expect(depth).toBeLessThan(0);
            expect(bike.fallen).toBe(true);
            expect(events).toContainEqual(expect.objectContaining({ kind: 'fall', player: 0, cause: 'building' }));
          }
        }
      }
    });

    it('only stops a slow rider of another team, as a building does', () => {
      const { bike, depth } = rideIn(0, 1, 2, 1);
      expect(bike.fallen).toBe(false);
      expect(depth).toBeLessThan(0);
    });

    it('holds the fastest motorcycle', () => {
      expect(rideIn(0, 3, 45).depth).toBeLessThan(0);
    });

    it('with road work on the junction of the corner only the own team gets round it, through its depot', () => {
      const way = (team: number) => {
        const world = cityWorld(plan);
        const obstacles = worldObstacles(world, [{ id: 1, type: 'road_work', segment: 0, lane: 0, pos: 0 }]);
        // From the road on the west side through the depot to the road on the north side.
        const bike = addBike(world, 0, { x: 5, y: -35, heading: Math.PI / 4 }, team);
        for (let tick = 0; tick < 12 * 30 && !bike.fallen && bike.y < -3; tick++) {
          stepPhysics(world, {
            tick, dt: 1 / 30, bikes: [{ player: 0, speedFactor: 1, control: { seq: tick + 1, throttle: 0.5, brake: 0, steer: 0 } }],
            obstacles, npcCars: [], quake: null, fall: [], standUp: [],
          }, CITY_STAGES);
        }
        return bike;
      };
      expect(way(0).y).toBeGreaterThanOrEqual(-3);
      expect(way(0).fallen).toBe(false);
      expect(way(2).y).toBeLessThan(-8.9);
    });

    it('is open for a motorcycle without a team', () => {
      expect(rideIn(0, undefined, 15).depth).toBeGreaterThan(5);
    });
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
