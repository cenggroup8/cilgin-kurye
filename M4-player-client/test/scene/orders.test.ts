import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import planJson from "../../assets/city_plan.json" with { type: "json" };
import { readGameState } from "../../src/game-state.ts";
import { BikeModel } from "../../src/scene/bike.ts";
import { Blocks } from "../../src/scene/blocks.ts";
import { groundHeight, SIDEWALK_TOP } from "../../src/scene/city.ts";
import { drawCustomer, LOOKS } from "../../src/scene/customers.ts";
import { customerSpot, loadingLid, loadingWay, OrderLayer, parcelSpot, PICKUP_S } from "../../src/scene/orders.ts";
import { BOX, cutLid } from "../../src/scene/scooter-model.ts";
import type { CityPlan, SceneOrder, ScenePlayer } from "../../src/scene/types.ts";

const plan = planJson as unknown as CityPlan;
const ground = groundHeight(plan);
const DT = 1 / 60;

const rider = (x: number, z: number): ScenePlayer => ({ id: 0, team: 0, tone: 0, x, z, heading: 0, lean: 0, speed: 0, sliding: false, fallen: false });

function game(x: number, z: number) {
  const layer = new OrderLayer(plan, ground);
  const bike = new BikeModel(0, 0);
  const bikes = new Map([[0, bike]]);
  const at = { x, z };
  bike.update(rider(x, z), DT);
  const step = (order: Partial<SceneOrder>, waiting = [0, 0, 0, 0], dt = DT) => {
    bike.update(rider(at.x, at.z), dt);
    layer.update([{ id: 0, team: 0, hasPackage: false, target: null, loadTicks: 0, ...order }], waiting, bikes, dt, at, 90);
    return layer.blocks.mesh.count;
  };
  return { layer, bike, at, step };
}

test("a customer stands on the sidewalk, not on the road and not in a house, for points on all four sides", () => {
  for (const [x, z, nx, nz] of [[150, 107, 0, 1], [150, 93, 0, -1], [207, 150, 1, 0], [193, 150, -1, 0], [50, 7, 0, 1], [493, 450, -1, 0]] as const) {
    const s = customerSpot(plan, { x, z });
    assert.equal(s.nx || 0, nx);
    assert.equal(s.nz || 0, nz);
    assert.equal(ground(s.x, s.z), SIDEWALK_TOP, `${s.x}, ${s.z}`);
    assert.ok(Math.hypot(s.x - x, s.z - z) < 4, "inside the ring of the delivery point");
  }
});

test("the parcel waits inside the pick-up circle, but not on the place where the riders start", () => {
  for (const store of plan.stores) {
    const p = parcelSpot(store, plan.world.size_m);
    const away = Math.hypot(p.x - store.pickup.x, p.z - store.pickup.z);
    assert.ok(away > 3 && away < store.pickup.radius_m - 1);
  }
});

test("the lid is open when the parcel comes down, and shut when the motorcycle may go", () => {
  assert.equal(loadingLid(0), 0);
  assert.equal(loadingWay(0), 0);
  for (let t = 0.4; t <= 0.8; t += 0.05) assert.ok(loadingLid(t) > 0.99, `${t}`);
  assert.equal(loadingWay(0.8), 1);
  assert.ok(loadingLid(PICKUP_S) < 0.1);
  assert.equal(loadingLid(PICKUP_S + 0.1), 0);
  let last = 0;
  for (let t = 0; t < 1.3; t += DT) {
    assert.ok(Math.abs(loadingLid(t) - last) < 0.14, "no jump");
    last = loadingLid(t);
  }
});

test("a pickup flies one parcel into the box and ends, also when the first frame counts backwards", () => {
  const g = game(18, 18);
  const order = { hasPackage: true, target: { x: 450, z: 393 } };
  g.step({ ...order, loadTicks: 33 }, undefined, -0.01);
  const seen = new Set<number>();
  for (let t = 0; t < 1.5; t += DT) seen.add(g.step({ ...order, loadTicks: Math.max(0, 33 - Math.round(t * 30)) }));
  assert.deepEqual([...seen].sort(), [0, 5], "the 5 blocks of one parcel, then nothing");
});

test("the depot shows one parcel for every package in the queue, and none for an empty queue", () => {
  const g = game(18, 18);
  const settle = (order: Partial<SceneOrder>, waiting: number) => {
    let n = 0;
    for (let i = 0; i < 120; i++) n = g.step(order, [waiting, 0, 0, 0]);
    return n / 5; // blocks of one parcel
  };
  for (const waiting of [0, 1, 3, 5, 2, 0]) assert.equal(settle({}, waiting), waiting);
  // The last package of the queue: it is gone after the pickup, and nothing comes in its place.
  assert.equal(settle({}, 1), 1);
  const order = { hasPackage: true, target: { x: 450, z: 393 } };
  g.step({ ...order, loadTicks: 33 }, [0, 0, 0, 0]);
  assert.equal(settle(order, 0), 0);
  // Two of three stay, one step further in the line.
  const h = game(18, 18);
  for (let i = 0; i < 60; i++) h.step({}, [3, 0, 0, 0]);
  const m = new THREE.Matrix4();
  const front = () => (h.layer.blocks.mesh.getMatrixAt(0, m), m.elements[14]!);
  const first = front();
  let n = 0;
  for (let i = 0; i < 120; i++) n = h.step({ ...order, loadTicks: Math.max(0, 33 - Math.floor(i / 2)) }, [2, 0, 0, 0]);
  assert.equal(n / 5, 2);
  assert.ok(Math.abs(front() - first) < 1e-6, "the next one stands at the front");
});

test("nothing is drawn while no parcel and no customer is near", () => {
  const g = game(250, 250);
  assert.equal(g.step({}, [3, 3, 3, 3]), 0);
  assert.equal(g.layer.blocks.mesh.visible, false);
  // Somebody who joins with a package: the customer is far away, and the pickup is long over.
  assert.equal(game(250, 250).step({ hasPackage: true, target: { x: 50, z: 7 } }), 0);
});

test("the customer comes softly, gets the parcel, and is gone two seconds later", () => {
  const g = game(150, 105);
  const order = { hasPackage: true, target: { x: 150, z: 107 } };
  g.step(order);
  let n = 0;
  for (let i = 0; i < 60; i++) n = g.step(order);
  assert.ok(n >= 14 && n <= 22, `${n} blocks`);
  const more = g.step({});
  assert.ok(more >= n + 5, "the parcel is on its way to the customer");
  for (let i = 0; i < 60 * 2.3; i++) n = g.step({});
  assert.equal(n, 0);
});

test("a customer makes room for the motorcycle", () => {
  const g = game(150, 107);
  const spot = customerSpot(plan, { x: 150, z: 107 });
  Object.assign(g.at, { x: spot.x - 0.3, z: spot.z });
  for (let i = 0; i < 30; i++) g.step({ hasPackage: true, target: { x: 150, z: 107 } });
  const m = new THREE.Matrix4();
  g.layer.blocks.mesh.getMatrixAt(0, m); // the body
  assert.ok(Math.hypot(m.elements[12] - g.at.x, m.elements[14] - g.at.z) > 1.5);
});

test("a new game starts without the orders of the last one", () => {
  const g = game(150, 105);
  const order = { hasPackage: true, target: { x: 150, z: 107 } };
  for (let i = 0; i < 30; i++) g.step(order);
  g.layer.clear(new Map([[0, g.bike]]));
  assert.equal(g.step({}), 0, "nobody gets a parcel for the order that was forgotten");
});

test("every customer is cheap: at most 500 triangles, in one draw call for all", () => {
  const blocks = new Blocks();
  const each = blocks.mesh.geometry.getAttribute("position").count / 3;
  assert.equal(each, 22);
  LOOKS.forEach((_, look) => {
    blocks.begin();
    drawCustomer(blocks, look, { x: 0, y: 0, z: 0, yaw: 0, jump: 0, stretch: 1, rightArm: 0, leftArm: 0, kick: 0, tilt: 0, fade: 1 });
    assert.ok(blocks.mesh.count * each <= 500, `${blocks.mesh.count * each}`);
  });
});

test("the lid is cut out of the box without new corners", () => {
  // The top and the bottom of a box as high as the delivery box, and something else on the motorcycle.
  const g = new THREE.BufferGeometry();
  const quad = (y: number, x = 0) => [[-0.2 + x, y, -0.1], [-0.2 + x, y, 0.25], [0.2 + x, y, 0.25], [0.2 + x, y, -0.1]].flat();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...quad(0.9), ...quad(0.5), ...quad(0.95, 1)], 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]);
  const cut = cutLid(g)!;
  assert.ok(BOX.rim < 0.9);
  assert.equal(cut.lid.index!.count / 3, 2);
  assert.equal(cut.open.index!.count / 3, 4);
  assert.equal(cut.lid.getAttribute("position"), g.getAttribute("position"));
});

test("the state gives the order of every player and the packages that wait", () => {
  const player = (index: number, delivery: object) => ({ index, team: index, name: `p${index}`, connected: true, pose: { x: 1, z: 2, heading: 0 }, delivery });
  const frame = readGameState({
    phase: "playing",
    players: [
      player(0, { hasPackage: true, compassTarget: { x: 150, z: 107 }, loadTicks: 12 }),
      player(1, { hasPackage: false, compassTarget: { x: 482, z: 18 } }),
    ],
    queues: [{ team: 0, waiting: 2 }, { team: 1, waiting: 0 }],
  }, 0, 0)!;
  assert.deepEqual(frame.orders, [
    { id: 0, team: 0, hasPackage: true, target: { x: 150, z: 107 }, loadTicks: 12 },
    { id: 1, team: 1, hasPackage: false, target: null, loadTicks: 0 },
  ]);
  assert.deepEqual(frame.waiting, [2, 0, 0, 0]);
});
