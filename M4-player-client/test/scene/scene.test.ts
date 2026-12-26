import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { BikeModel, shownLean } from "../../src/scene/bike.ts";
import { ChaseCamera, chaseSpot } from "../../src/scene/camera.ts";
import { CarLayer } from "../../src/scene/cars.ts";
import { OUTER_WALL_MARGIN_M } from "../../src/physics-model/physics/collide/constants.ts";
import { logoCorner } from "../../src/scene/team-logos.ts";
import { buildDepotGates, GATE_TOP, gateColor, showGates } from "../../src/scene/depot-gates.ts";
import { buildTeamSigns } from "../../src/scene/team-signs.ts";
import { buildCity, LAWN_TOP, showDetail, SIDEWALK_TOP } from "../../src/scene/city.ts";
import { buildKitchen } from "../../src/scene/depot-kitchen.ts";
import { buildFence, FENCE_M, FENCE_TOP_M, MEADOW_M, meadowHeight, outside } from "../../src/scene/meadow.ts";
import { forwardOf, playerColor, roadWidth, yawOf } from "../../src/scene/pose.ts";
import { Town } from "../../src/scene/town.ts";
import type { CityPlan, ScenePlayer } from "../../src/scene/types.ts";
import planJson from "../../assets/city_plan.json" with { type: "json" };

const plan = planJson as unknown as CityPlan;
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("heading 0 looks north (-z) and 90 looks east (+x)", () => {
  close(forwardOf(0).x, 0);
  close(forwardOf(0).z, -1);
  close(forwardOf(90).x, 1);
  close(forwardOf(90).z, 0);
});

test("a model that looks down -z, turned by yawOf, looks along forwardOf", () => {
  for (const h of [0, 37, 90, 180, 251, 359]) {
    const v = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yawOf(h));
    close(v.x, forwardOf(h).x);
    close(v.z, forwardOf(h).z);
  }
});

test("the town stays on the building footprints of the plan and under their heights", () => {
  const city = buildCity(plan);
  const solid = [...city.town.batches].filter(([skin]) => /houseWall|aptWall|aptShop|glass|roofTile|roofFlat|door/.test(skin));
  assert.ok(solid.length >= 5, solid.map(([skin]) => skin).join());
  const inside = (poly: readonly (readonly number[])[], x: number, z: number) => {
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    return x >= Math.min(...xs) - 1 && x <= Math.max(...xs) + 1 && z >= Math.min(...zs) - 1 && z <= Math.max(...zs) + 1;
  };
  const p = new THREE.Vector3();
  for (const [skin, { pos }] of solid) {
    for (let i = 0; i < pos.length; i += 3) {
      p.fromArray(pos, i);
      const home = plan.buildings.find((b) => inside(b.footprint, p.x, p.z));
      assert.ok(home, `${skin} vertex outside every block at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
      assert.ok(p.y <= home!.height_m + 0.6, `${skin} too high in block ${home!.id}: ${p.y}`);
    }
  }
  assert.ok(city.triangles > 1000 && city.triangles < 50000, `${city.triangles} triangles`);
});

test("the city is cut into parts of one block that share one material, so what is out of view costs nothing", () => {
  const city = buildCity(plan);
  assert.equal(city.parts.length, 49); // 5 x 5 blocks and one ring of meadow around them
  assert.equal(new Set(city.parts.map((m) => m.material)).size, 1);
  let triangles = 0;
  for (const m of [...city.parts, ...city.details]) {
    assert.equal(m.material, city.parts[0]!.material);
    const n = m.geometry.getAttribute("position").count;
    for (const name of ["normal", "uv", "color", "layer"]) assert.equal(m.geometry.getAttribute(name).count, n, name);
    triangles += n / 3;
  }
  assert.equal(triangles, city.triangles);
  // A camera on the road sees a part of the city, not all of it.
  const camera = new ChaseCamera(844 / 390);
  camera.view = 340;
  const seen = (x: number, z: number, heading: number) => {
    for (let i = 0; i < 60; i++) camera.follow({ x, z, heading, speed: 0 }, 1 / 30);
    camera.camera.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.camera.projectionMatrix, camera.camera.matrixWorldInverse));
    showDetail(city.details, x, z, 45);
    return [...city.parts, ...city.details].filter((m) => m.visible).filter((m) => frustum.intersectsObject(m)).reduce((sum, m) => sum + m.geometry.getAttribute("position").count / 3, 0);
  };
  for (const [x, z, h] of [[301.75, 250, 0], [1.75, 300, 0], [201.75, 201.75, 90]] as const) {
    const part = seen(x, z, h) / city.triangles;
    assert.ok(part > 0.05 && part < 0.4, `${Math.round(part * 100)}% at ${x}, ${z}`);
  }
});

test("lamps, lights and bushes are only drawn in the blocks near the player", () => {
  const city = buildCity(plan);
  showDetail(city.details, 250, 250, 45);
  const near = city.details.filter((m) => m.visible);
  assert.ok(near.length >= 1 && near.length <= 4, `${near.length} blocks`);
  for (const m of near) assert.ok(Math.abs(m.userData.x - 250) <= 95 && Math.abs(m.userData.z - 250) <= 95);
  showDetail(city.details, 250, 250, Infinity);
  assert.ok(city.details.every((m) => m.visible));
});

test("the fence is four pictures in one draw call and looks into the city", () => {
  const g = buildFence(plan.world.size_m).geometry;
  const pos = g.getAttribute("position");
  assert.equal(pos.count, 4 * 6);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    const front = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const inward = new THREE.Vector3(250, 0, 250).sub(a.clone().add(b).multiplyScalar(0.5)).setY(0).normalize();
    assert.ok(front.dot(inward) > 0.9, `triangle ${i / 3}`);
    for (const p of [a, b, c]) close(outside(plan.world.size_m, p.x, p.z), FENCE_M);
  }
});

test("the posts of the fence stand all around the city, where the physics stops the motorcycle", () => {
  const city = buildCity(plan);
  const size = plan.world.size_m;
  const fence = city.town.batches.get("paint")!.pos;
  const seen = new Set<string>();
  for (let i = 0; i < fence.length; i += 3) {
    const [x, y, z] = [fence[i]!, fence[i + 1]!, fence[i + 2]!];
    assert.ok(Math.abs(outside(size, x, z) - FENCE_M) < 0.3, `${x}, ${z}`);
    assert.ok(y < SIDEWALK_TOP + FENCE_TOP_M + 0.2);
    // Every 5 m of each side has a piece of the fence.
    const side = z < -9 ? "n" : z > size + 9 ? "s" : x < -9 ? "w" : "e";
    seen.add(`${side}${Math.floor((side === "n" || side === "s" ? x : z) / 5)}`);
  }
  assert.equal(FENCE_M, OUTER_WALL_MARGIN_M);
  for (const side of "nswe") for (let k = 0; k < size / 5; k++) assert.ok(seen.has(`${side}${k}`), `no fence at ${side} ${k * 5} m`);
});

test("the meadow has no holes and no folds, is flat behind the fence and rises to hills", () => {
  const city = buildCity(plan);
  const size = plan.world.size_m;
  const p = city.town.batches.get("grass")!.pos;
  let area = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, az, bx, bz, cx, cz] = [p[i]!, p[i + 2]!, p[i + 3]!, p[i + 5]!, p[i + 6]!, p[i + 8]!];
    if (outside(size, (ax + bx + cx) / 3, (az + bz + cz) / 3) < 0) continue; // the gardens
    area += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
  }
  const square = (out: number) => (size + 2 * out) ** 2;
  close(area, square(MEADOW_M) - square(FENCE_M - 0.3), 1);
  for (let x = 0; x <= size; x += 25) {
    assert.ok(meadowHeight(size, x, -15) < 0.3);
    assert.ok(meadowHeight(size, x, -MEADOW_M) > 6);
  }
});

test("one store per team at its pickup point", () => {
  const city = buildCity(plan);
  assert.equal(city.stores.length, 4);
  plan.stores.forEach((s, i) => {
    assert.equal(city.stores[i].position.x, s.pickup.x);
    assert.equal(city.stores[i].position.z, s.pickup.z);
  });
});

test("every depot has a kitchen full of food: inside its walls, under the roof and away from the pick-up circle", () => {
  for (const store of plan.stores) {
    const town = new Town(plan.world.size_m);
    buildKitchen(town, store, plan.world.size_m);
    const xs = store.depot!.footprint.map((p) => p[0]!);
    const zs = store.depot!.footprint.map((p) => p[1]!);
    assert.ok(town.triangles > 800 && town.triangles < 1300, `${town.triangles} triangles`);
    for (const food of ["bag", "pizzaStack", "burger", "pizza", "durum", "fridge", "fire", "table", "thermal"] as const) assert.ok(town.batches.get(food)!.triangles > 0, food);
    for (const { pos } of town.batches.values()) {
      for (let i = 0; i < pos.length; i += 3) {
        const [x, y, z] = [pos[i]!, pos[i + 1]!, pos[i + 2]!];
        assert.ok(x >= Math.min(...xs) - 0.01 && x <= Math.max(...xs) + 0.01 && z >= Math.min(...zs) - 0.01 && z <= Math.max(...zs) + 0.01, `${x}, ${z}`);
        assert.ok(y >= LAWN_TOP && y < 8.2, `${y}`);
        // The beams and the lamps hang over the riders.
        if (y > 7) continue;
        assert.ok(Math.hypot(x - store.pickup.x, z - store.pickup.z) > store.pickup.radius_m + 5, `${x}, ${z}`);
        // The way out: nothing stands near the two open sides, only what is at the walls.
        const west = store.pickup.x < plan.world.size_m / 2;
        const north = store.pickup.z < plan.world.size_m / 2;
        const toWall = Math.min(west ? Math.max(...xs) - x : x - Math.min(...xs), north ? Math.max(...zs) - z : z - Math.min(...zs));
        const toOpen = Math.min(west ? x - Math.min(...xs) : Math.max(...xs) - x, north ? z - Math.min(...zs) : Math.max(...zs) - z);
        if (y > LAWN_TOP + 0.05) assert.ok(toWall < 6 || toOpen > 13, `${x}, ${z} is in the way out`);
      }
    }
  }
});

test("stripes in the colour of the team close the two open sides of its depot, up to the middle of the posts", () => {
  const gates = buildDepotGates(plan).children as THREE.Mesh[];
  assert.deepEqual(gates.map((g) => g.userData.team), plan.stores.map((s) => s.team));
  const size = plan.world.size_m;
  plan.stores.forEach((s, i) => {
    const place = gates[i].geometry.getAttribute("position");
    const color = gates[i].geometry.getAttribute("color");
    assert.equal(place.count, 2 * 4); // sides x corners
    const xs = s.depot!.footprint.map((p) => p[0]);
    const zs = s.depot!.footprint.map((p) => p[1]);
    const outerX = s.pickup.x < size / 2 ? Math.min(...xs) : Math.max(...xs);
    const outerZ = s.pickup.z < size / 2 ? Math.min(...zs) : Math.max(...zs);
    const team = new THREE.Color(gateColor(s.team));
    for (let k = 0; k < place.count; k++) {
      assert.ok(Math.abs(place.getX(k) - outerX) < 1e-3 || Math.abs(place.getZ(k) - outerZ) < 1e-3);
      assert.ok(place.getY(k) > 0 && place.getY(k) <= GATE_TOP);
      assert.ok(Math.abs(color.getX(k) - team.r) < 1e-3 && Math.abs(color.getZ(k) - team.b) < 1e-3);
      assert.ok(color.getW(k) > 0.1);
    }
  });
});

test("a player sees the stripes of the other teams, never those of the own depot", () => {
  const gates = buildDepotGates(plan);
  const seen = () => gates.children.filter((g) => g.visible).map((g) => g.userData.team);
  showGates(gates, 2);
  assert.deepEqual(seen(), [0, 1, 3]);
  showGates(gates, 0);
  assert.deepEqual(seen(), [1, 2, 3]);
  showGates(gates, undefined);
  assert.deepEqual(seen(), [0, 1, 2, 3]);
});

test("the logo of each team is on both sides of the sign of its store", () => {
  const signs = buildTeamSigns(plan);
  const place = signs.geometry.getAttribute("position");
  const uv = signs.geometry.getAttribute("uv");
  assert.equal(place.count, 4 * 2 * 4);
  plan.stores.forEach((s, i) => {
    const [left, bottom, right, top] = logoCorner(s.team);
    for (let side = 0; side < 2; side++) {
      const first = i * 8 + side * 4;
      for (let k = first; k < first + 4; k++) {
        assert.ok(Math.hypot(place.getX(k) - s.pickup.x, place.getZ(k) - s.pickup.z) < 14);
        assert.ok(uv.getX(k) >= left && uv.getX(k) <= right && uv.getY(k) >= bottom && uv.getY(k) <= top);
      }
      // Seen from its own side the left edge of the logo is on the left, so the letters are not mirrored.
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(place, first + k));
      const out = b!.clone().sub(a!).cross(c!.clone().sub(a!));
      const inward = new THREE.Vector3(plan.world.size_m / 2 - s.pickup.x, 0, plan.world.size_m / 2 - s.pickup.z);
      assert.equal(Math.sign(out.dot(inward)), side === 0 ? 1 : -1);
    }
  });
  assert.equal(new Set(plan.stores.map((s) => logoCorner(s.team).join())).size, 4);
});

test("lane marks stay off the intersections", () => {
  const city = buildCity(plan);
  const half = roadWidth(plan.grid) / 2;
  assert.ok(city.markings.length > 2000);
  {
    for (const p of city.markings) {
      const inside = plan.nodes.some((n) => Math.abs(p.x - n.x) < half && Math.abs(p.z - n.z) < half);
      assert.ok(!inside, `mark at ${p.x}, ${p.z}`);
    }
  }
});

test("traffic lights stand at the crossings, lamps along the roads, and the lights change", () => {
  const city = buildCity(plan);
  assert.ok(city.props.signals.length >= 100);
  assert.ok(city.props.lamps.length >= 100);
  const bulbs = city.props.group.getObjectByName("signal-bulbs") as THREE.InstancedMesh;
  const c = new THREE.Color();
  const lit = () => {
    const out: string[] = [];
    for (let i = 0; i < 6; i++) {
      bulbs.getColorAt(i, c);
      out.push(c.getHexString());
    }
    return out.join();
  };
  city.props.update(1);
  const first = lit();
  city.props.update(8);
  assert.notEqual(lit(), first);
});

test("the chase camera is behind and above the motorcycle and looks ahead", () => {
  for (const heading of [0, 90, 200]) {
    const f = forwardOf(heading);
    const { eye, look } = chaseSpot({ x: 100, z: 50, heading, speed: 10 });
    assert.ok((eye.x - 100) * f.x + (eye.z - 50) * f.z < -3);
    assert.ok((look.x - 100) * f.x + (look.z - 50) * f.z > 0);
    assert.ok(eye.y > 2);
  }
});

test("camera shake starts and stops on the first frame of the new quake state", () => {
  const rider = { x: 100, z: 50, heading: 90, speed: 0 };
  const camera = new ChaseCamera(1);
  camera.follow(rider, 1 / 60);
  const normalPosition = camera.camera.position.clone();
  const normalRotation = camera.camera.quaternion.clone();

  camera.quakeStrength = 0.6;
  camera.follow(rider, 1 / 60);
  assert.ok(camera.camera.position.distanceTo(normalPosition) > 0.05);

  camera.quakeStrength = 0;
  camera.follow(rider, 1 / 60);
  assert.ok(camera.camera.position.distanceTo(normalPosition) < 1e-9);
  assert.ok(camera.camera.quaternion.angleTo(normalRotation) < 1e-7);
});

test("NPC cars use one draw call for any number of cars, up to the capacity", () => {
  const layer = new CarLayer(8);
  const car = (id: number) => ({ id, x: id * 10, z: 0, heading: 90, length: 4.5, width: 1.9, offroad: false });
  layer.update([car(1), car(2), car(3)]);
  const bodies = layer.group.getObjectByName("car-bodies") as THREE.InstancedMesh;
  assert.equal(bodies.count, 3);
  layer.update(Array.from({ length: 20 }, (_, i) => car(i)));
  assert.equal(bodies.count, 8);
});

test("a motorcycle far away is one simple shape, and the whole model again when it is near", () => {
  const bike = new BikeModel(2, 0);
  const shown = () => {
    let calls = 0;
    let triangles = 0;
    bike.root.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      calls++;
      triangles += (o.geometry.index?.count ?? o.geometry.getAttribute("position").count) / 3;
    });
    return { calls, triangles };
  };
  const near = shown();
  bike.setFar(true);
  assert.deepEqual(shown(), { calls: 1, triangles: 60 });
  bike.setFar(false);
  assert.deepEqual(shown(), near);
});

test("the motorcycle leans smoothly to the right and lies down when it falls", () => {
  const bike = new BikeModel(1);
  const pose: ScenePlayer = { id: 0, team: 1, tone: 0, x: 10, z: 20, heading: 90, lean: 0, speed: 8, sliding: false, fallen: false };
  bike.update(pose, 1 / 60);
  assert.equal(bike.root.position.x, 10);
  assert.equal(bike.root.position.z, 20);
  bike.update({ ...pose, lean: 0.4 }, 1 / 60);
  const first = -bike.body.rotation.z;
  assert.ok(first > 0 && first < 0.05, `no jump: ${first}`);
  for (let i = 0; i < 120; i++) bike.update({ ...pose, lean: 0.4 }, 1 / 60);
  close(-bike.body.rotation.z, shownLean(0.4), 0.02);
  for (let i = 0; i < 120; i++) bike.update({ ...pose, lean: 0.79 }, 1 / 60);
  assert.ok(-bike.body.rotation.z < 0.43, "a hard turn leans less than 25 degrees");
  const head = new THREE.Vector3(0, 2, 0).applyEuler(bike.body.rotation);
  assert.ok(head.x > 0);
  for (let i = 0; i < 120; i++) bike.update({ ...pose, fallen: true }, 1 / 60);
  assert.ok(Math.abs(bike.body.rotation.z) > 1.2);
});

test("the scooter is cheap to draw: few meshes, shared shapes per team, real size", () => {
  const a = new BikeModel(2, 1);
  const b = new BikeModel(2, 1);
  const meshes: THREE.Mesh[] = [];
  a.root.traverse((o) => o instanceof THREE.Mesh && meshes.push(o));
  assert.ok(meshes.length <= 10, `${meshes.length} meshes`);
  const other: THREE.Mesh[] = [];
  b.root.traverse((o) => o instanceof THREE.Mesh && other.push(o));
  meshes.forEach((m, i) => assert.equal(m.geometry, other[i].geometry));
  a.update({ id: 0, team: 2, tone: 1, x: 0, z: 0, heading: 0, lean: 0, speed: 0, sliding: false, fallen: false }, 1 / 60);
  a.root.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(a.root);
  close(size.min.y, 0, 0.02);
  assert.ok(size.max.y > 1.6 && size.max.y < 1.9, `height ${size.max.y}`);
  const length = size.max.z - size.min.z;
  assert.ok(length > 1.7 && length < 2.1, `length ${length}`);
});

test("eight liveries: a light and a dark tone for each team, from the board contract", () => {
  const seen = new Set<string>();
  for (let team = 0; team < 4; team++) for (const tone of [0, 1]) seen.add(playerColor(team, tone));
  assert.equal(seen.size, 8);
  for (let team = 0; team < 4; team++) {
    const light = new THREE.Color(playerColor(team, 0)).getHSL({ h: 0, s: 0, l: 0 }).l;
    const dark = new THREE.Color(playerColor(team, 1)).getHSL({ h: 0, s: 0, l: 0 }).l;
    assert.ok(light > dark);
  }
});

test("the camera zooms out a little with speed, and does not trail far behind at speed", () => {
  const settled = (speed: number) => {
    const cam = new ChaseCamera(2);
    let x = 100;
    for (let i = 0; i < 300; i++) {
      x += speed / 60;
      cam.follow({ x, z: 50, heading: 90, speed }, 1 / 60);
    }
    return Math.hypot(cam.camera.position.x - x, cam.camera.position.z - 50);
  };
  const rest = settled(0);
  const fast = settled(20);
  assert.ok(Math.abs(rest - 3.6) < 0.01);
  assert.ok(fast > rest + 0.5, "the zoom out is still there");
  assert.ok(fast < rest + 1.4, `20 m/s: ${fast} m behind, at rest ${rest}`);
  assert.ok(settled(45) < fast + 0.3, "and it does not go on growing above 20 m/s");
});
