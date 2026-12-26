import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEGMENTS, segmentToWorld, ROAD_HALF, WORLD_SIZE } from '../../src/map/city.ts';
import { hitTest } from '../../src/map/hit-test.ts';
import { project, unproject, ROAD_SCALE } from '../../src/map/projection.ts';

test('wider streets leave the junctions fixed and the map reversible, including the perimeter', () => {
  for (let x = -ROAD_HALF; x <= WORLD_SIZE + ROAD_HALF; x += 0.25) {
    assert.ok(project(x) < project(x + 0.25));
    assert.ok(Math.abs(unproject(project(x)) - x) < 1e-8);
  }
  for (const { ax, az } of SEGMENTS) {
    assert.equal(project(ax), ax);
    assert.equal(project(az), az);
    assert.equal(project(ax + ROAD_HALF) - project(ax - ROAD_HALF), 2 * ROAD_HALF * ROAD_SCALE);
  }
});

test('picking projected lane centres returns the same road, lane and lengthwise position', () => {
  for (const { id } of SEGMENTS) {
    for (const lane of [0, 1, 2, 3, 4]) {
      for (const pos of [0.1, 0.35, 0.5, 0.9]) {
        const { x, z } = segmentToWorld(id, lane, pos);
        const hit = hitTest(unproject(project(x)), unproject(project(z)));
        assert.equal(hit?.segment, id);
        assert.equal(hit.lane, lane);
        assert.equal(hit.pos, pos);
      }
    }
  }
});
