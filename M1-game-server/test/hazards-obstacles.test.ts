import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { HazardControl } from "../src/admin/admin.js";
import { MAX_OBSTACLES, nodeAt, OBSTACLE_TYPES, type Obstacle } from "../src/hazards/estimates.js";
import { ObstacleList } from "../src/hazards/obstacles.js";
import { FakeClock, FakeParams, TPS } from "./hazards-fakes.js";

function setup() {
  const params = new FakeParams();
  const clock = new FakeClock();
  const list = new ObstacleList({ params, clock });
  return { params, clock, list };
}

function run(list: ObstacleList, ticks: number): void {
  for (let i = 0; i < ticks; i++) list.tick();
}

const ROAD_WORK = { type: "road_work", segment: 12, lane: 1, pos: 0.5 } as const;

it("a new obstacle gets an id, an end time from its parameter, and raises the version", () => {
  const { list } = setup();
  expect(list.version).toBe(0);
  const r = list.addObstacle(ROAD_WORK);
  expect(r).toStrictEqual({ ok: true, id: 0 });
  expect(list.version).toBe(1);
  const [o] = list.items;
  expect(o).toStrictEqual({ id: 0, type: "road_work", segment: 12, lane: 1, pos: 0.5, source: "admin", endTick: 30 * TPS });
});

it("ids count up and every change raises the version by one", () => {
  const { list } = setup();
  list.addObstacle(ROAD_WORK);
  list.addObstacle({ ...ROAD_WORK, segment: 13 });
  list.removeObstacle(0);
  expect(list.items.map((o) => o.id)).toStrictEqual([1]);
  expect(list.version).toBe(3);
});

it("a wrong obstacle is refused and changes nothing", () => {
  const { list } = setup();
  const bad = [
    [{ ...ROAD_WORK, segment: -1 }, "unknown_road"],
    [{ ...ROAD_WORK, segment: 60 }, "unknown_road"],
    [{ ...ROAD_WORK, segment: 1.5 }, "unknown_road"],
    [{ ...ROAD_WORK, lane: 5 }, "unknown_lane"],
    [{ ...ROAD_WORK, lane: -1 }, "unknown_lane"],
    [{ ...ROAD_WORK, pos: 1.1 }, "bad_pos"],
    [{ ...ROAD_WORK, pos: Number.NaN }, "bad_pos"],
    [{ ...ROAD_WORK, type: "lava" }, "bad_type"],
  ] as const;
  for (const [input, error] of bad) {
    expect(list.addObstacle(input as never)).toStrictEqual({ ok: false, error });
  }
  expect(list.items.length).toBe(0);
  expect(list.version).toBe(0);
});

it("every road of the city plan and the edges of lane and position are accepted", () => {
  const { list } = setup();
  expect(list.addObstacle({ ...ROAD_WORK, segment: 0, lane: 0, pos: 0 }).ok).toBe(true);
  expect(list.addObstacle({ ...ROAD_WORK, segment: 59, lane: 4, pos: 1 }).ok).toBe(true);
});

it("removing an unknown id is refused and does not raise the version", () => {
  const { list } = setup();
  list.addObstacle(ROAD_WORK);
  expect(list.removeObstacle(7)).toStrictEqual({ ok: false, error: "unknown_obstacle" });
  expect(list.version).toBe(1);
  expect(list.removeObstacle(0)).toStrictEqual({ ok: true });
  expect(list.items.length).toBe(0);
  expect(list.version).toBe(2);
});

it("close road puts road work on the whole segment, once", () => {
  const { list } = setup();
  const first = list.closeRoad(20);
  expect(first).toStrictEqual({ ok: true, id: 0 });
  expect(list.items[0]).toStrictEqual({ id: 0, type: "road_work", segment: 20, lane: 0, pos: 0.5, source: "admin", endTick: 900 });
  const again = list.closeRoad(20);
  expect(again).toStrictEqual({ ok: false, error: "already_there" });
  expect(list.items.length).toBe(1);
  expect(list.version).toBe(1);
  expect(list.closeRoad(60)).toStrictEqual({ ok: false, error: "unknown_road" });
});

it("the time of an obstacle comes from the parameter of its type", () => {
  const { list, params } = setup();
  params.set("obstacles.puddle.duration_s", 10);
  params.set("obstacles.accident.duration_s", 0.5);
  list.addObstacle({ ...ROAD_WORK, type: "puddle" });
  list.addObstacle({ ...ROAD_WORK, type: "accident" });
  expect(list.items.map((o) => o.endTick)).toStrictEqual([10 * TPS, 15]);
});

it("a changed parameter does not change an obstacle that is already there", () => {
  const { list, params } = setup();
  list.addObstacle(ROAD_WORK);
  params.set("obstacles.road_work.duration_s", 5);
  list.addObstacle({ ...ROAD_WORK, segment: 14 });
  expect(list.items.map((o) => o.endTick)).toStrictEqual([900, 150]);
});

it("an obstacle ends exactly at its end time and the version goes up once", () => {
  const { list, params } = setup();
  params.set("obstacles.road_work.duration_s", 0.1); // 3 ticks
  list.addObstacle(ROAD_WORK);
  const v = list.version;
  run(list, 2);
  expect(list.items.length).toBe(1);
  expect(list.version).toBe(v);
  const ended = list.tick();
  expect(ended.map((o) => o.id)).toStrictEqual([0]);
  expect(list.items.length).toBe(0);
  expect(list.version).toBe(v + 1);
  run(list, 5);
  expect(list.version).toBe(v + 1);
});

it("two obstacles that end in the same tick raise the version once", () => {
  const { list, params } = setup();
  params.set("obstacles.road_work.duration_s", 0.1);
  list.addObstacle(ROAD_WORK);
  list.addObstacle({ ...ROAD_WORK, segment: 13 });
  const v = list.version;
  run(list, 3);
  expect(list.items.length).toBe(0);
  expect(list.version).toBe(v + 1);
});

it("an obstacle added later ends later", () => {
  const { list, params } = setup();
  params.set("obstacles.road_work.duration_s", 0.1);
  list.addObstacle(ROAD_WORK);
  run(list, 2);
  list.addObstacle({ ...ROAD_WORK, segment: 13 });
  run(list, 1);
  expect(list.items.map((o) => o.segment)).toStrictEqual([13]);
  expect(list.ticksLeft(1)).toBe(2);
  expect(list.ticksLeft(0)).toBe(undefined);
});

it("in a pause no time passes and nothing ends", () => {
  const { list, clock, params } = setup();
  params.set("obstacles.road_work.duration_s", 0.1);
  list.addObstacle(ROAD_WORK);
  run(list, 1);
  clock.clockRunning = false;
  const v = list.version;
  run(list, 1000);
  expect(list.ticks).toBe(1);
  expect(list.items.length).toBe(1);
  expect(list.version).toBe(v);
  expect(list.ticksLeft(0)).toBe(2);
  clock.clockRunning = true;
  run(list, 1);
  expect(list.items.length).toBe(1);
  run(list, 1);
  expect(list.items.length).toBe(0);
});

it("an obstacle added during a pause starts counting when the game goes on", () => {
  const { list, clock, params } = setup();
  params.set("obstacles.road_work.duration_s", 0.1);
  clock.clockRunning = false;
  list.addObstacle(ROAD_WORK);
  run(list, 50);
  expect(list.ticksLeft(0)).toBe(3);
});

it("the list that is given out cannot be changed", () => {
  const { list } = setup();
  list.addObstacle(ROAD_WORK);
  const [o] = list.items;
  expect(() => {
    (o as { lane: number }).lane = 3;
  }).toThrow(TypeError);
  (list.items as Obstacle[]).pop();
  expect(list.items.length).toBe(1);
});

it("clear empties the list, restarts ids and time, and the version never goes down", () => {
  const { list } = setup();
  list.addObstacle(ROAD_WORK);
  run(list, 4);
  const v = list.version;
  list.clear();
  expect(list.items.length).toBe(0);
  expect(list.ticks).toBe(0);
  expect(list.version).toBe(v + 1);
  list.clear();
  expect(list.version).toBe(v + 1);
  expect(list.addObstacle(ROAD_WORK)).toStrictEqual({ ok: true, id: 0 });
});

it("the random spawner and the earthquake can give their own source and time", () => {
  const { list } = setup();
  expect(list.add({ ...ROAD_WORK, source: "quake", durationTicks: 40 })).toStrictEqual({ ok: true, id: 0 });
  expect(list.items[0]!.source).toBe("quake");
  expect(list.items[0]!.endTick).toBe(40);
  expect(list.add({ ...ROAD_WORK, durationTicks: 0 })).toStrictEqual({ ok: false, error: "bad_duration" });
  expect(list.add({ ...ROAD_WORK, durationTicks: Number.NaN })).toStrictEqual({ ok: false, error: "bad_duration" });
});

it("the same calls give the same list and version", () => {
  function play() {
    const { list, params } = setup();
    params.set("obstacles.road_work.duration_s", 0.2);
    list.addObstacle(ROAD_WORK);
    run(list, 3);
    list.closeRoad(7);
    list.addObstacle({ type: "puddle", segment: 1, lane: 2, pos: 0.25 });
    list.removeObstacle(0);
    run(list, 10);
    return { items: list.items, version: list.version, ticks: list.ticks };
  }
  expect(play()).toStrictEqual(play());
});

it("ObstacleList fits the three calls of HazardControl (PR #61), and takes every obstacle type", () => {
  const { list } = setup();
  // The compiler checks the signatures here; the expect only makes sure that the variable is used.
  const control: Pick<HazardControl, "addObstacle" | "removeObstacle" | "closeRoad"> = list;
  expect(control, "ObstacleList has the HazardControl calls").toBe(list);
  // The admin handler passes exactly these four fields, with a type from its own list.
  for (const type of OBSTACLE_TYPES) {
    const r = list.addObstacle({ type, segment: 3, lane: 1, pos: 0.5 });
    expect(r.ok, type).toBe(true);
  }
});

it("a whole junction has one size, and its road work does not count as a closed road", () => {
  const { list } = setup();
  expect(list.addObstacle({ type: "road_work", segment: 12, lane: 0, pos: 0, length: 30 })).toStrictEqual({ ok: true, id: 0 });
  expect(list.items[0]).not.toHaveProperty("length");
  expect(list.closeRoad(12)).toStrictEqual({ ok: true, id: 1 });
});

const THERE = { ok: false, error: "already_there" };

it("clicking again and again puts one obstacle of a type on a lane, wherever on the lane the click is", () => {
  const { list } = setup();
  expect(list.addObstacle(ROAD_WORK).ok).toBe(true);
  for (let i = 0; i < 500; i++) expect(list.addObstacle({ ...ROAD_WORK, pos: i / 500 })).toStrictEqual(THERE);
  expect(list.items.length).toBe(1);
  expect(list.version).toBe(1); // a refused click costs the phones nothing
  // Another lane, another road and another type are other places.
  expect(list.addObstacle({ ...ROAD_WORK, lane: 2 }).ok).toBe(true);
  expect(list.addObstacle({ ...ROAD_WORK, segment: 13 }).ok).toBe(true);
  expect(list.addObstacle({ ...ROAD_WORK, type: "puddle" }).ok).toBe(true);
});

it("the place is free again when the obstacle is erased or its time is over", () => {
  const { list, params } = setup();
  params.set("obstacles.road_work.duration_s", 0.1);
  list.addObstacle(ROAD_WORK);
  list.removeObstacle(0);
  expect(list.addObstacle(ROAD_WORK).ok).toBe(true);
  run(list, 3);
  expect(list.addObstacle(ROAD_WORK).ok).toBe(true);
});

it("the whole road takes the place of its lanes for the admin only, and then no lane gets a second one", () => {
  const { list } = setup();
  for (const lane of [1, 3]) list.addObstacle({ ...ROAD_WORK, type: "puddle", lane });
  list.addObstacle(ROAD_WORK); // another type stays
  const whole = { type: "puddle", segment: 12, lane: 0, pos: 0.5, length: 90 } as const;
  expect(list.add({ ...whole, source: "random" })).toStrictEqual(THERE);
  expect(list.add({ ...whole, source: "quake" })).toStrictEqual(THERE);
  expect(list.addObstacle(whole).ok).toBe(true);
  expect(list.items.map((o) => [o.type, o.lane])).toStrictEqual([["road_work", 1], ["puddle", 0]]);
  expect(list.addObstacle(whole)).toStrictEqual(THERE);
  expect(list.addObstacle({ ...whole, lane: 4 })).toStrictEqual(THERE);
});

it("a junction is one place, whichever of its roads names it, and it is not the road", () => {
  const plan = JSON.parse(readFileSync(new URL("../../contracts/city_plan.json", import.meta.url), "utf8"));
  for (const s of plan.segments) expect([nodeAt(s.id, 0), nodeAt(s.id, 1)]).toStrictEqual([s.a, s.b]);
  const { list } = setup();
  const ends = plan.segments.flatMap((s: { id: number }) => [0, 1].map((pos) => ({ type: "puddle", segment: s.id, lane: 0, pos })));
  const ok = ends.filter((o: never) => list.addObstacle(o).ok);
  expect(ok).toHaveLength(36);
  expect(list.addObstacle({ type: "puddle", segment: 0, lane: 1, pos: 0 }).ok).toBe(true);
});

it("the list is never longer than MAX_OBSTACLES, and there is room again after one is erased", () => {
  const { list } = setup();
  const all = OBSTACLE_TYPES.flatMap((type) => [1, 2, 3, 4].flatMap((lane) => Array.from({ length: 60 }, (_, segment) => ({ type, segment, lane, pos: 0.5 }))));
  const answers = all.map((o) => list.addObstacle(o));
  expect(answers.filter((r) => r.ok)).toHaveLength(MAX_OBSTACLES);
  expect(answers.at(-1)).toStrictEqual({ ok: false, error: "too_many_obstacles" });
  // A bigger one that takes the place of others still fits in a full list.
  expect(list.addObstacle({ type: all[0]!.type, segment: 0, lane: 0, pos: 0.5 }).ok).toBe(true);
  list.removeObstacle(list.items[0]!.id);
  expect(list.addObstacle({ type: "puddle", segment: 40, lane: 1, pos: 0.5 }).ok).toBe(true);
});

const DRAWN = { type: "puddle", segment: 12, lane: 1 } as const;
const shape = (list: ObstacleList) => list.items.map((o) => [o.lane, o.pos, o.length]);

it("two stretches that cross are one obstacle over both, and the later one says how long it stays", () => {
  const { list, params } = setup();
  params.set("obstacles.puddle.duration_s", 10);
  list.addObstacle({ ...DRAWN, pos: 0.3, length: 40 }); // 10-50 m
  run(list, 9 * TPS);
  expect(list.addObstacle({ ...DRAWN, pos: 0.6, length: 40 }).ok).toBe(true); // 40-80 m
  expect(shape(list)).toStrictEqual([[1, 0.45, 70]]);
  run(list, 2 * TPS); // the first one would be over now: nothing of the place goes away
  expect(shape(list)).toStrictEqual([[1, 0.45, 70]]);
  run(list, 8 * TPS);
  expect(list.items).toHaveLength(0);
});

it("a new one that is over sooner does not take the time of the old one", () => {
  const { list, params } = setup();
  params.set("obstacles.puddle.duration_s", 100);
  list.addObstacle({ ...DRAWN, pos: 0.3, length: 40 });
  params.set("obstacles.puddle.duration_s", 5);
  list.addObstacle({ ...DRAWN, pos: 0.6, length: 40 });
  expect(list.items.map((o) => o.endTick)).toStrictEqual([100 * TPS]);
});

it("a second one inside the first adds nothing, but the place stays as long as the second one asked for", () => {
  const { list, params } = setup();
  params.set("obstacles.puddle.duration_s", 10);
  list.addObstacle({ ...DRAWN, pos: 0.5, length: 60 });
  run(list, 9 * TPS);
  expect(list.addObstacle({ ...DRAWN, pos: 0.4, length: 20 })).toStrictEqual(THERE);
  expect(list.add({ ...DRAWN, pos: 0.4, source: "quake", durationTicks: 3 })).toStrictEqual(THERE); // shorter: no change
  run(list, 9 * TPS);
  expect(shape(list)).toStrictEqual([[1, 0.5, 60]]);
});

it("the same stretch again and again stays one, also at the ends of the road and at the longest length", () => {
  const { list } = setup();
  for (const [pos, length] of [[0.1, 33.3], [0.9, 33.3], [0.5, 90]] as const) {
    list.clear();
    expect(list.addObstacle({ ...DRAWN, pos, length }).ok).toBe(true);
    for (let i = 0; i < 20; i++) expect(list.addObstacle({ ...DRAWN, pos, length })).toStrictEqual(THERE);
    expect(list.items).toHaveLength(1);
  }
  // From one end to the other, a piece at a time: never longer than the game takes.
  list.clear();
  for (let pos = 0; pos <= 1; pos += 0.05) list.addObstacle({ ...DRAWN, pos, length: 12 });
  expect(shape(list)).toStrictEqual([[1, 0.5, 90]]);
});

it("a stretch on the whole road that crosses one on a lane is the whole road over both, in any order", () => {
  for (const lanes of [[0, 1], [1, 0]]) {
    const { list } = setup();
    list.addObstacle({ ...DRAWN, lane: lanes[0]!, pos: 0.3, length: 40 });
    expect(list.addObstacle({ ...DRAWN, lane: lanes[1]!, pos: 0.6, length: 40 }).ok).toBe(true);
    expect(shape(list)).toStrictEqual([[0, 0.45, 70]]);
  }
});

it("a stretch that does not touch the one on its lane is refused, and the old place stays", () => {
  const { list } = setup();
  list.addObstacle({ ...DRAWN, pos: 0.2, length: 20 });
  expect(list.addObstacle({ ...DRAWN, pos: 0.8, length: 20 })).toStrictEqual(THERE);
  expect(list.addObstacle({ ...DRAWN, lane: 0, pos: 0.8, length: 20 })).toStrictEqual(THERE);
  expect(shape(list)).toStrictEqual([[1, 0.2, 20]]);
});

it("a stretch over a clicked one joins it with its usual size (a puddle is 26 m)", () => {
  const { list } = setup();
  list.addObstacle({ ...DRAWN, pos: 0.5 }); // 37-63 m
  expect(list.addObstacle({ ...DRAWN, pos: 0.7, length: 20 }).ok).toBe(true); // 60-80 m
  expect(shape(list)).toStrictEqual([[1, 0.585, 43]]);
});
