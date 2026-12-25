// A drawn obstacle (the admin drags along the road): its length changes the shape (M3-2).
import { describe, expect, it } from 'vitest';
import type { Obstacle } from '../../../src/common/types.js';
import { createWorld, DEFAULT_PHYSICS_PARAMS, type PhysicsWorld } from '../../../src/physics/index.js';
import { colliderSurface, obstacleShapes, obstacleSites } from '../../../src/physics/collide/index.js';
import {
  ACCIDENT_CAR_SPACING_M,
  ACCIDENT_LANE_BLOCK_LENGTH_M,
  BARRIER_THICKNESS_M,
  PUDDLE_LENGTH_M,
} from '../../../src/physics/collide/constants.js';
import { fromContractObstacle } from '../../../src/traffic/npc/contract.js';
import { m3City } from '../../fakes/cityPlan.js';

const graph = m3City().graph;
// Road 0 of the fake city: east-west at y = 0. Forward edge 0 goes east (x 7 to 93); lane 0 of it is at y = -1.75.
const roadWork = (over: Partial<Obstacle> = {}): Obstacle => ({ id: 1, type: 'roadWork', roadId: 0, ...over });
const accident = (over: Partial<Obstacle> = {}): Obstacle => ({ id: 2, type: 'accident', roadId: 0, ...over });
const puddle = (over: Partial<Obstacle> = {}): Obstacle => ({ id: 3, type: 'puddle', roadId: 0, ...over });

function ground(o: Obstacle, x: number, y: number) {
  const world: PhysicsWorld = createWorld();
  world.graph = graph;
  return colliderSurface(world)(x, y, DEFAULT_PHYSICS_PARAMS, { obstacles: [o], quake: null }).grip;
}

describe('the length of a drawn obstacle', () => {
  it('is passed on from the contract (metres along the road); none or 0 or a bad one is the usual size', () => {
    const g = m3City().graph;
    const base = { id: 1, type: 'puddle' as const, segment: 0, lane: 1, pos: 0.5 };
    expect(fromContractObstacle({ ...base, length: 30 }, g).length).toBe(30);
    expect(fromContractObstacle(base, g)).not.toHaveProperty('length');
    expect(fromContractObstacle({ ...base, length: 0 }, g)).not.toHaveProperty('length');
    expect(fromContractObstacle({ ...base, length: Number.NaN }, g)).not.toHaveProperty('length');
  });

  it('a puddle of length 60 is slippery 30 m to each side of the middle, not the usual 13', () => {
    const middle = { s: 43, lane: 0 };
    expect(PUDDLE_LENGTH_M).toBe(26);
    expect(ground(puddle({ ...middle }), 50 + 12, -1.75)).toBeLessThan(1); // inside the usual 26 m
    expect(ground(puddle({ ...middle }), 50 + 20, -1.75)).toBe(1); // outside the usual 26 m
    expect(ground(puddle({ ...middle, length: 60 }), 50 + 20, -1.75)).toBeLessThan(1);
    expect(ground(puddle({ ...middle, length: 60 }), 50 + 31, -1.75)).toBe(1);
    // A short one that the admin drew stays short.
    expect(ground(puddle({ ...middle, length: 8 }), 50 + 5, -1.75)).toBe(1);
  });

  it('a road work block is as thick as it is long, and never thinner than the usual', () => {
    const [usual] = obstacleShapes([roadWork()], graph);
    const [long] = obstacleShapes([roadWork({ length: 20 })], graph);
    const [short] = obstacleShapes([roadWork({ length: 0.2 })], graph);
    expect(usual!.box.length).toBe(BARRIER_THICKNESS_M);
    expect(long!.box.length).toBe(20);
    expect(long!.box.width).toBe(usual!.box.width);
    expect(short!.box.length).toBe(BARRIER_THICKNESS_M);
  });

  it('an accident of length 18 is a row of 3 crashed cars along the road, 6 m apart, around the middle', () => {
    const one = obstacleShapes([accident({ lane: 0, s: 43 })], graph);
    expect(one).toHaveLength(1);
    const row = obstacleShapes([accident({ lane: 0, s: 43, length: 18 })], graph);
    expect(row).toHaveLength(Math.round(18 / ACCIDENT_CAR_SPACING_M));
    expect(row.map((r) => r.id)).toEqual([2, 2, 2]);
    const xs = row.map((r) => r.box.x);
    expect(xs[1]! - xs[0]!).toBeCloseTo(ACCIDENT_CAR_SPACING_M, 9);
    expect(xs[2]! - xs[1]!).toBeCloseTo(ACCIDENT_CAR_SPACING_M, 9);
    expect(xs[1]).toBeCloseTo(one[0]!.box.x, 9); // the middle car is where the single one stood
    for (const r of row) {
      expect(r.box.y).toBeCloseTo(-1.75, 9);
      expect(r.box.length).toBe(ACCIDENT_LANE_BLOCK_LENGTH_M);
      expect(r.hit).toBe('obstacle');
    }
  });

  it('the site of an obstacle keeps its length', () => {
    expect(obstacleSites([puddle({ lane: 0, length: 12 })], graph)[0]!.length).toBe(12);
    expect(obstacleSites([puddle({ lane: 0 })], graph)[0]).not.toHaveProperty('length');
  });
});
