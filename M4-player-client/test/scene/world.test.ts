import assert from "node:assert/strict";
import { test } from "node:test";
import { groundHeight, LAWN_TOP, SIDEWALK_TOP } from "../../src/scene/city.ts";
import * as THREE from "three";
import { APPEAR_S, appearScale, ObstacleLayer, placeObstacle, PUDDLE_LENGTH_M } from "../../src/scene/obstacles.ts";
import { blink, DELIVERY_RADIUS_M, markerLook, STORE_RADIUS_M, TargetMarker, wave } from "../../src/scene/target-marker.ts";
import { quakeShake } from "../../src/scene/scene.ts";
import { advance, blendCar, EXTRAPOLATE_S, lerpHeading, SnapshotBuffer } from "../../src/scene/snapshots.ts";
import type { CityPlan, SceneCar } from "../../src/scene/types.ts";
import { fromContractPoint } from "../../src/physics-model/common/coords.ts";
import { cityWorld, worldObstacles, type WorldPlan } from "../../src/physics-model/physics/index.ts";
import planJson from "../../assets/city_plan.json" with { type: "json" };

const plan = planJson as unknown as CityPlan;
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const car = (id: number, x: number, heading = 90): SceneCar => ({ id, x, z: 0, heading, length: 4.5, width: 1.9, offroad: false });

test("other riders and cars are drawn a little in the past, between two server states", () => {
  const feed = new SnapshotBuffer<SceneCar>(blendCar, 0.1);
  feed.push(0, [car(1, 0)], 10);
  feed.push(1 / 30, [car(1, 1)], 10 + 1 / 30);
  feed.push(2 / 30, [car(1, 2)], 10 + 2 / 30);
  const [c] = feed.sample(10 + 2 / 30 + 0.1 - 0.5 / 30);
  close(c.x, 1.5, 1e-6);
});

test("late or lost states do not make things jump: the newest pose is held", () => {
  const feed = new SnapshotBuffer<SceneCar>(blendCar, 0.1);
  feed.push(0, [car(1, 0)], 5);
  feed.push(1 / 30, [car(1, 1)], 5.2);
  feed.push(2 / 30, [car(1, 2)], 5.21);
  const [held] = feed.sample(9);
  close(held.x, 2);
  const [early] = feed.sample(0);
  close(early.x, 0);
});

test("a car that appears is drawn at once, one that left is gone", () => {
  const feed = new SnapshotBuffer<SceneCar>(blendCar, 0);
  feed.push(0, [car(1, 0), car(2, 5)], 0);
  feed.push(1, [car(1, 1), car(3, 9)], 1);
  const ids = feed.sample(0.5).map((c) => c.id).sort();
  assert.deepEqual(ids, [1, 3]);
});

test("headings blend the short way round", () => {
  close(lerpHeading(350, 10, 0.5), 0);
  close(lerpHeading(10, 350, 0.25), 5);
});

test("an obstacle sits on its segment, in its lane, right-hand traffic", () => {
  const east = placeObstacle(plan, { id: 1, type: "puddle", segment: 0, lane: 1, pos: 0.5 })!;
  close(east.x, 50);
  close(east.z, plan.grid.lane_width_m / 2);
  const back = placeObstacle(plan, { id: 2, type: "accident", segment: 0, lane: 4, pos: 0.25 })!;
  close(back.x, 25);
  close(back.z, -1.5 * plan.grid.lane_width_m);
  const south = placeObstacle(plan, { id: 3, type: "road_work", segment: 31, lane: 0, pos: 0.5 })!;
  close(south.x, 100);
  close(south.z, 50);
  assert.equal(placeObstacle(plan, { id: 4, type: "puddle", segment: 999, lane: 0, pos: 0 }), null);
});

test("obstacles are instanced and rebuilt only when the list changes", () => {
  const layer = new ObstacleLayer(plan);
  const list = [
    { id: 1, type: "road_work" as const, segment: 31, lane: 0, pos: 0.5 },
    { id: 2, type: "accident" as const, segment: 0, lane: 3, pos: 0.8 },
    { id: 3, type: "puddle" as const, segment: 0, lane: 1, pos: 0.5 },
    { id: 4, type: "heavy_traffic" as const, segment: 1, lane: 0, pos: 0.5 },
  ];
  layer.update(list);
  const c = layer.counts;
  assert.ok(c.cone > 8 && c.board >= 20 && c.body === 1 && c.puddle === 1, JSON.stringify(c));
  assert.equal(layer.group.children.length, 8);
  layer.update([]);
  assert.equal(layer.counts.cone, 0);
});

test("a full list (120 obstacles) is drawn whole, also with the biggest ones", () => {
  const layer = new ObstacleLayer(plan);
  const junctions = plan.nodes.map((n) => {
    const s = plan.segments.find((s) => s.a === n.id || s.b === n.id)!;
    return { segment: s.id, lane: 0, pos: s.a === n.id ? 0 : 1 };
  });
  const roads = plan.segments.flatMap((s) => [1, 2, 3, 4].map((lane) => ({ segment: s.id, lane, pos: 0.5, length: 90 })));
  for (const type of ["road_work", "accident", "puddle"] as const) {
    for (const places of [roads, [...junctions, ...roads]]) {
      const list = places.slice(0, 120).map((p, id) => ({ id, type, ...p }));
      const want: Record<string, number> = {};
      for (const o of list) {
        layer.update([o]);
        for (const [k, n] of Object.entries(layer.counts)) want[k] = (want[k] ?? 0) + n;
      }
      layer.update(list);
      assert.deepEqual(layer.counts, want, type);
    }
  }
});

test("the earthquake shakes more near its centre and not at all far away", () => {
  const q = { x: 250, z: 250, radius: 140, magnitude: 7 };
  assert.ok(quakeShake(q, 250, 250) > quakeShake(q, 340, 250));
  assert.ok(quakeShake(q, 250, 250) <= 0.7 + 1e-9);
  assert.equal(quakeShake(q, 0, 0), 0);
  close(quakeShake(q, 390, 250), 0.49); // at the edge of the area it is still clear to see
  assert.ok(quakeShake(q, 400, 250) < 0.49 && quakeShake(q, 400, 250) > 0); // and it does not stop at a line
  assert.equal(quakeShake(null, 250, 250), 0);
});

test("wheels stay on top: road 0, sidewalk and lawn at their own heights", () => {
  const at = groundHeight(plan);
  assert.equal(at(50, 0), 0);
  assert.equal(at(100, 50), 0);
  assert.equal(at(50, 8), SIDEWALK_TOP);
  assert.equal(at(18, 18), LAWN_TOP);
  assert.equal(at(-6, 50), 0); // the outer road
  assert.equal(at(-9, 50), SIDEWALK_TOP); // the sidewalk in front of the fence
});

test("the puddle knows when the bike is in it, for the splash sound", () => {
  const layer = new ObstacleLayer(plan);
  layer.update([{ id: 1, type: "puddle", segment: 0, lane: 1, pos: 0.5 }]);
  const lane = plan.grid.lane_width_m;
  assert.equal(layer.inPuddle(50, lane / 2), true);
  assert.equal(layer.inPuddle(50 + PUDDLE_LENGTH_M / 2 - 0.1, lane / 2), true);
  assert.equal(layer.inPuddle(50 + PUDDLE_LENGTH_M / 2 + 0.1, lane / 2), false);
  assert.equal(layer.inPuddle(50, -lane), false);
  layer.update([]);
  assert.equal(layer.inPuddle(50, lane / 2), false);
});

test("the water is drawn exactly where the physics is slippery, in every lane and also when the admin draws it long", () => {
  const world = cityWorld(plan as unknown as WorldPlan);
  const layer = new ObstacleLayer(plan);
  for (const segment of [2, 33]) {
    for (const lane of [0, 1, 2, 3, 4]) {
      for (const length of [undefined, 12, 60]) {
        const puddle = { id: 1, type: "puddle" as const, segment, lane, pos: 0.5, ...(length ? { length } : {}) };
        layer.update([puddle]);
        const p = placeObstacle(plan, puddle)!;
        const scene = { obstacles: worldObstacles(world, [puddle]), quake: null };
        let wet = 0;
        for (let along = -35.05; along < 36; along += 1.1) {
          for (let across = -9.05; across < 9.1; across += 0.317) {
            const x = p.x + p.ux * along - p.uz * (across - p.side);
            const z = p.z + p.uz * along + p.ux * (across - p.side);
            const at = fromContractPoint(x, z);
            const slippery = world.surfaceAt(at.x, at.y, world.params, scene).grip < world.params.grip;
            assert.equal(layer.inPuddle(x, z), slippery, `segment ${segment} lane ${lane} length ${length}: ${along}, ${across}`);
            if (slippery) wet++;
            if (slippery) assert.ok(Math.abs(across) <= 7.01, "never on the sidewalk");
          }
        }
        assert.ok(wet > 100);
      }
    }
  }
});

test("an obstacle that appears grows in with a small overshoot; the ones that were there do not", () => {
  assert.ok(appearScale(0) < 0.01);
  assert.ok(appearScale(APPEAR_S * 0.5) > 0.5);
  assert.equal(Math.max(...[0.3, 0.5, 0.7, 0.8].map((t) => appearScale(APPEAR_S * t))) > 1, true);
  close(appearScale(APPEAR_S), 1, 1e-9);
  close(appearScale(APPEAR_S * 5), 1, 1e-9);

  const widthOf = (layer: ObstacleLayer, index: number) => {
    const m = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    (layer as unknown as { meshes: Record<string, THREE.InstancedMesh> }).meshes.puddle!.getMatrixAt(index, m);
    m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
    return scale.z;
  };
  const layer = new ObstacleLayer(plan);
  const old = { id: 1, type: "puddle" as const, segment: 0, lane: 1, pos: 0.5 };
  layer.update([old], 100);
  const full = widthOf(layer, 0);
  layer.update([old, { id: 2, type: "puddle" as const, segment: 3, lane: 1, pos: 0.5 }], 101);
  close(widthOf(layer, 0), full, 1e-9); // the old one stays whole
  assert.ok(widthOf(layer, 1) < full * 0.1, "the new one has just begun to grow"); // age 0
  layer.update([old, { id: 2, type: "puddle" as const, segment: 3, lane: 1, pos: 0.5 }], 101 + APPEAR_S * 0.4);
  const mid = widthOf(layer, 1);
  assert.ok(mid > full * 0.3 && mid < full * 1.3, `growing: ${mid} of ${full}`);
  layer.update([old, { id: 2, type: "puddle" as const, segment: 3, lane: 1, pos: 0.5 }], 101 + APPEAR_S + 0.01);
  close(widthOf(layer, 1), full, 1e-9);
  // the same list again after it has grown: nothing is rebuilt any more
  const matrix = (layer as unknown as { meshes: Record<string, THREE.InstancedMesh> }).meshes.puddle!.instanceMatrix.version;
  layer.update([old, { id: 2, type: "puddle" as const, segment: 3, lane: 1, pos: 0.5 }], 200);
  assert.equal((layer as unknown as { meshes: Record<string, THREE.InstancedMesh> }).meshes.puddle!.instanceMatrix.version, matrix);
});

test("cars and riders are drawn where they are now: moved on along their heading by the time they were held back", () => {
  const moved = advance([car(1, 100, 90), { ...car(2, 100, 0), speed: 10 }, { ...car(3, 0, 180), speed: 20 }]);
  close(moved[0]!.x, 100); // no speed: stays
  const east = advance([{ ...car(1, 100, 90), speed: 10 }])[0]!;
  close(east.x, 100 + 10 * EXTRAPOLATE_S, 1e-9);
  close(east.z, 0, 1e-9);
  close(moved[1]!.z, -10 * EXTRAPOLATE_S, 1e-9); // north is -z
  close(moved[2]!.z, 20 * EXTRAPOLATE_S, 1e-9); // south
  const slow = advance([{ ...car(4, 5, 90), speed: 0.1 }]);
  close(slow[0]!.x, 5); // a standing car does not creep
  // the blend keeps the speed
  assert.equal(blendCar({ ...car(1, 0), speed: 4 }, { ...car(1, 1), speed: 8 }, 0.5).speed, 6);
});

test("a drawn obstacle: a puddle as long as drawn, a row of crashed cars, a long road work zone with a barrier at each end", () => {
  const layer = new ObstacleLayer(plan);
  layer.update([{ id: 1, type: "accident", segment: 0, lane: 1, pos: 0.5 }], 0);
  assert.equal(layer.counts.body, 1);
  layer.update([{ id: 1, type: "accident", segment: 0, lane: 1, pos: 0.5, length: 18 }], 0);
  assert.equal(layer.counts.body, 3); // 18 m / 6 m
  layer.update([{ id: 2, type: "road_work", segment: 31, lane: 0, pos: 0.5 }], 0);
  const one = layer.counts.board!;
  layer.update([{ id: 2, type: "road_work", segment: 31, lane: 0, pos: 0.5, length: 24 }], 0);
  assert.equal(layer.counts.board, one * 2); // a barrier at each end
  assert.ok(layer.counts.cone! > 8);
  // a puddle keeps the length (the scale of the instance along the road)
  const layer2 = new ObstacleLayer(plan);
  layer2.update([{ id: 3, type: "puddle", segment: 0, lane: 1, pos: 0.5, length: 30 }], 0);
  const m = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  (layer2 as unknown as { meshes: Record<string, THREE.InstancedMesh> }).meshes.puddle!.getMatrixAt(0, m);
  m.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
  close(scale.x, 30, 1e-9);
});

test("an obstacle on a whole junction: the water lies where the physics is slippery, barriers and wrecks fill the block", () => {
  const world = cityWorld(plan as unknown as WorldPlan);
  for (const [segment, pos] of [[6, 0], [5, 1], [0, 0], [59, 1]] as const) {
    const puddle = { id: 1, type: "puddle" as const, segment, lane: 0, pos };
    const layer = new ObstacleLayer(plan);
    layer.update([puddle]);
    const p = placeObstacle(plan, puddle)!;
    const scene = { obstacles: worldObstacles(world, [puddle]), quake: null };
    for (let dx = -9.05; dx < 9.1; dx += 0.9) {
      for (let dz = -9.05; dz < 9.1; dz += 0.9) {
        const at = fromContractPoint(p.x + dx, p.z + dz);
        assert.equal(layer.inPuddle(p.x + dx, p.z + dz), world.surfaceAt(at.x, at.y, world.params, scene).grip < world.params.grip, `${segment}: ${dx}, ${dz}`);
      }
    }
  }
  const layer = new ObstacleLayer(plan);
  layer.update([{ id: 1, type: "road_work", segment: 6, lane: 0, pos: 0 }], 0);
  assert.equal(layer.counts.board, 4 * 40); // a barrier on each side
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  for (let i = 0; i < 160; i++) {
    (layer as unknown as { meshes: Record<string, THREE.InstancedMesh> }).meshes.board!.getMatrixAt(i, m);
    at.setFromMatrixPosition(m);
    close(Math.max(Math.abs(at.x - 100), Math.abs(at.z - 100)), 9.9, 1e-3);
  }
  layer.update([{ id: 2, type: "accident", segment: 6, lane: 0, pos: 0 }], 0);
  assert.equal(layer.counts.body, 5);
});

test("many obstacles at once (an earthquake): the layers hold them all", () => {
  const layer = new ObstacleLayer(plan);
  const many = Array.from({ length: 30 }, (_, i) => ({ id: i, type: "road_work" as const, segment: i, lane: 0, pos: 0.5 }));
  layer.update(many, 0);
  assert.equal(layer.counts.board, 30 * 40);
});

test("the target marker: the team colour, 4 m with a package and the 10 m of the store without; it blinks and sends out a wave", () => {
  const delivery = markerLook(true, "#195a62");
  const store = markerLook(false, "#195a62");
  assert.equal(delivery.radius, DELIVERY_RADIUS_M);
  assert.equal(delivery.color, "#195a62"); // the colour of the team, like the store
  assert.equal(store.radius, STORE_RADIUS_M);
  assert.equal(store.color, "#195a62");
  const lows = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map(blink);
  assert.ok(Math.max(...lows) <= 1 && Math.min(...lows) >= 0.35 - 1e-9);
  assert.ok(Math.max(...lows) - Math.min(...lows) > 0.4, "it really blinks");
  close(wave(0), 0);
  close(wave(0.75), 0.5);
  close(wave(1.5), 0);
  const marker = new TargetMarker();
  assert.equal(marker.group.visible, false);
  marker.set({ x: 100, z: 50 }, 0.1, delivery);
  assert.equal(marker.group.visible, true);
  close(marker.group.position.x, 100);
  close(marker.group.position.z, 50);
  marker.update(0.3);
  marker.set(null, 0, delivery);
  assert.equal(marker.group.visible, false);
});
