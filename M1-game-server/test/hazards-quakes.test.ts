import { expect, it } from "vitest";
import type { HazardControl } from "../src/admin/admin.js";
import { PARAMS } from "../src/admin/param-list.js";
import type { ActiveQuake, BoardQuakeEvent } from "../src/hazards/estimates.js";
import { ObstacleList } from "../src/hazards/obstacles.js";
import { Penalties } from "../src/hazards/penalties.js";
import { BOARD_WAIT_S } from "../src/hazards/estimates.js";
import { Quakes, zoneCenter } from "../src/hazards/quakes.js";
import { PLAN } from "./delivery-fakes.js";
import { FakeBoard, FakeClock, FakeParams, TPS, farPlayers } from "./hazards-fakes.js";

function setup() {
  const params = new FakeParams();
  const clock = new FakeClock();
  const board = new FakeBoard();
  const obstacles = new ObstacleList({ params, clock });
  const penalties = new Penalties({ params, clock });
  const players = farPlayers();
  const quakes = new Quakes({ params, clock, plan: PLAN, board, players: () => players, obstacles, penalties });
  return { params, clock, board, obstacles, penalties, players, quakes };
}

function run(quakes: Quakes, obstacles: ObstacleList, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    quakes.tick();
    obstacles.tick();
  }
}

const hit = (magnitude: number, zone: number, source: BoardQuakeEvent["source"] = "hand"): BoardQuakeEvent => ({
  source,
  magnitude,
  zone,
  confidence: 0.9,
});

// ---- centre and radius ----

it("the centre of a zone follows contracts/README.md; −1 is the middle of the board", () => {
  const r = (v: number) => Math.round(v * 100) / 100;
  expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((z) => [r(zoneCenter(z).x), r(zoneCenter(z).z)])).toStrictEqual([
    [83.33, 83.33], [250, 83.33], [416.67, 83.33],
    [83.33, 250], [250, 250], [416.67, 250],
    [83.33, 416.67], [250, 416.67], [416.67, 416.67],
  ]);
  expect(zoneCenter(-1)).toStrictEqual({ x: 250, z: 250 });
});

it("the radius is radius_per_mag_m × min(10, strength × quake.strength)", () => {
  const { quakes, params } = setup();
  expect(quakes.radiusOf(7, 4)).toBe(70);
  expect(quakes.radiusOf(0, 4)).toBe(0);
  expect(quakes.radiusOf(10, 4)).toBe(100);
  params.set("quake.strength", 2);
  expect(quakes.radiusOf(4, 4)).toBe(80);
  expect(quakes.radiusOf(7, 4)).toBe(100); // 14 is cut at 10
  params.set("quake.strength", 0.5);
  expect(quakes.radiusOf(8, 4)).toBe(40);
  params.set("quake.radius_per_mag_m", 20);
  expect(quakes.radiusOf(8, 4)).toBe(80);
});

it("a weak earthquake is raised to quake.min_magnitude, from every source", () => {
  for (const source of ["hand", "motors", "admin"] as const) {
    const { quakes, board, params } = setup();
    params.set("quake.min_magnitude", 8);
    board.connected = false;
    if (source === "admin") quakes.quake(2, 4);
    else quakes.onBoardEvent(hit(2, 4, source));
    expect(quakes.active).toMatchObject({ source, magnitude: 8, radius: 80 });
    quakes.clear();
    quakes.quake(9, 4); // a stronger one stays as it is
    expect(quakes.active).toMatchObject({ magnitude: 9 });
  }
});

it("with the start values a light hit anywhere reaches everybody, and the damage is around the hit", () => {
  const start = (name: string) => PARAMS.find((p) => p.name === name)!.start;
  for (let zone = 0; zone <= 8; zone++) {
    const { quakes, players, params, obstacles } = setup();
    for (const name of ["quake.min_magnitude", "quake.radius_per_mag_m"]) params.set(name, start(name));
    params.set("quake.hit_gap_s", 0);
    [[0, 0], [500, 0], [0, 500], [500, 500]].forEach(([x, z], i) => (players[i] = { x: x!, z: z!, fallen: false }));
    let near = 0;
    let far = 0;
    const roads = [0, 0];
    for (let i = 0; i < 40; i++) {
      quakes.onBoardEvent(hit(1.7 + i / 100, zone));
      if (i === 0) expect(quakes.takeFalls()).toStrictEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      const hits = new Set(quakes.active!.roads);
      const c = zoneCenter(zone);
      const at = new Map(PLAN.nodes.map((n) => [n.id, n]));
      for (const s of PLAN.segments) {
        const [a, b] = [at.get(s.a)!, at.get(s.b)!];
        const isNear = Math.hypot((a.x + b.x) / 2 - c.x, (a.z + b.z) / 2 - c.z) < 125;
        roads[isNear ? 0 : 1]!++;
        if (hits.has(s.id)) isNear ? near++ : far++;
      }
      while (quakes.active) run(quakes, obstacles, 1); // the next one gets other random numbers
    }
    expect(near / roads[0]!).toBeGreaterThan(2 * (far / roads[1]!));
  }
});

it("a whole-board earthquake (zone −1) covers the whole city, at any strength", () => {
  const { quakes, players, board, obstacles } = setup();
  board.connected = false; // the admin button starts it at once
  players[0] = { x: 0, z: 0, fallen: false }; // a corner, 353.6 m from the middle
  players[1] = { x: 500, z: 500, fallen: false };
  players[2] = { x: 250, z: 250, fallen: false };
  expect(quakes.quake(0, -1)).toStrictEqual({ ok: true });
  expect(quakes.active).toMatchObject({ centerX: 250, centerZ: 250, radius: 360 });
  expect(quakes.takeFalls()).toStrictEqual([0, 1, 2, 3, 4, 5, 6, 7]); // everybody
  expect(obstacles.items).toHaveLength(0); // nothing yet: the board shakes first
  // Not every road of the city plan: some are hit, and by different things.
  const effects = quakes.active!.effects;
  run(quakes, obstacles, 5 * TPS);
  expect(obstacles.items.length).toBe(effects.length);
  expect(effects.length).toBeGreaterThan(0);
  expect(effects.length).toBeLessThan(60);
});

it("a strong whole-board earthquake does not close all the roads: the damage is mixed", () => {
  const { quakes, obstacles, board } = setup();
  board.connected = false;
  quakes.quake(10, -1);
  const effects = quakes.active!.effects;
  const roadWork = effects.filter((e) => e.type === "road_work");
  expect(effects.length).toBeGreaterThan(15);
  expect(effects.length).toBeLessThan(60);
  expect(roadWork.length).toBeGreaterThan(0);
  expect(roadWork.length).toBeLessThan(effects.length / 2);
  expect(new Set(effects.map((e) => e.type))).toStrictEqual(new Set(["road_work", "heavy_traffic", "puddle", "accident"]));
  expect(new Set(effects.map((e) => e.segment)).size).toBe(effects.length); // one thing on a road
  expect(obstacles.items).toHaveLength(0);
});

it("a hand hit, the motors and the admin button with the same strength give the same area", () => {
  const areas = (["hand", "motors", "admin"] as const).map((source) => {
    const { quakes, board } = setup();
    board.connected = false;
    if (source === "admin") quakes.quake(7, 4);
    else quakes.onBoardEvent(hit(7, 4, source));
    const q = quakes.active as ActiveQuake;
    return { source: q.source, c: [q.centerX, q.centerZ, q.radius], roads: q.roads, falls: q.falls };
  });
  expect(areas.map((a) => a.source)).toStrictEqual(["hand", "motors", "admin"]);
  expect(areas[1]!.c).toStrictEqual(areas[0]!.c);
  expect(areas[2]!.c).toStrictEqual(areas[0]!.c);
  expect(areas[0]!.c).toStrictEqual([250, 250, 70]);
  expect(areas[1]!.roads).toStrictEqual(areas[0]!.roads);
  expect(areas[2]!.roads).toStrictEqual(areas[0]!.roads);
});

// ---- who falls ----

it("a player falls inside the radius, on the edge too, and not just outside", () => {
  const { quakes, players, penalties } = setup();
  players[0] = { x: 250, z: 250, fallen: false }; // in the centre
  players[1] = { x: 320, z: 250, fallen: false }; // exactly 70 m
  players[2] = { x: 320.01, z: 250, fallen: false }; // a little more
  players[3] = { x: 250, z: 179.99, fallen: false }; // 70.01 m to the north
  players[4] = { x: 250, z: 180, fallen: false }; // exactly 70 m
  quakes.onBoardEvent(hit(7, 4));
  expect(quakes.takeFalls()).toStrictEqual([0, 1, 4]);
  expect(penalties.players()).toStrictEqual([0, 1, 4]);
});

it("every fall is one penalty of game.penalty_s", () => {
  const { quakes, players, penalties } = setup();
  players[2] = { x: 260, z: 250, fallen: false };
  quakes.onBoardEvent(hit(7, 4));
  expect(penalties.remainingTicks(2)).toBe(3 * TPS);
  expect(quakes.active?.falls).toStrictEqual([2]);
});

it("a player who has fallen already gets no second penalty and no new fall", () => {
  const { quakes, players, penalties } = setup();
  players[0] = { x: 250, z: 250, fallen: true };
  quakes.onBoardEvent(hit(7, 4));
  expect(quakes.takeFalls()).toStrictEqual([]);
  expect(penalties.players()).toStrictEqual([]);
});

it("a player who already waits in a penalty keeps that one penalty", () => {
  const { quakes, players, penalties, clock } = setup();
  players[0] = { x: 250, z: 250, fallen: false };
  penalties.onFall(0);
  clock.clockRunning = true;
  penalties.tick();
  penalties.tick(); // 2 ticks gone
  quakes.onBoardEvent(hit(7, 4));
  expect(penalties.remainingTicks(0)).toBe(3 * TPS - 2);
  expect(quakes.takeFalls()).toStrictEqual([]); // M3 knows this fall already
});

it("takeFalls gives each fall once", () => {
  const { quakes, players } = setup();
  players[5] = { x: 250, z: 250, fallen: false };
  quakes.onBoardEvent(hit(7, 4));
  expect(quakes.takeFalls()).toStrictEqual([5]);
  expect(quakes.takeFalls()).toStrictEqual([]);
});

// ---- roads: the shaking comes first, the damage later, and not on every road ----

const NEAR = [12, 17, 44, 45]; // radius 70 round zone 4: h_2_2, h_3_2, v_2_2, v_2_3

it("only roads whose middle is inside the radius can be hit, and only some of them", () => {
  const { quakes } = setup();
  quakes.onBoardEvent(hit(10, 4)); // radius 100 m
  const q = quakes.active!;
  const inside = (id: number) => {
    const a = PLAN.nodes.find((n) => n.id === PLAN.segments.find((s) => s.id === id)!.a)!;
    const b = PLAN.nodes.find((n) => n.id === PLAN.segments.find((s) => s.id === id)!.b)!;
    return Math.hypot((a.x + b.x) / 2 - q.centerX, (a.z + b.z) / 2 - q.centerZ) <= q.radius;
  };
  const candidates = PLAN.segments.filter((s) => inside(s.id)).length;
  expect(q.roads.every(inside)).toBe(true);
  expect(q.roads.length).toBeGreaterThan(0);
  expect(q.roads.length).toBeLessThan(candidates);
  void NEAR;
});

it("nothing appears at the start; the damage appears one by one between 25% and 65% of the earthquake", () => {
  const { quakes, obstacles, board } = setup();
  board.connected = false;
  quakes.quake(8, -1);
  const effects = quakes.active!.effects;
  expect(effects.length).toBeGreaterThan(3);
  expect(obstacles.items).toHaveLength(0);
  expect(obstacles.version).toBe(0);
  const length = 5 * TPS;
  for (const e of effects) {
    expect(e.tick).toBeGreaterThanOrEqual(Math.round(length * 0.25));
    expect(e.tick).toBeLessThanOrEqual(Math.round(length * 0.65));
  }
  expect(new Set(effects.map((e) => e.tick)).size).toBeGreaterThan(2); // not all in the same tick
  const counts: number[] = [];
  for (let t = 0; t < length; t++) {
    quakes.tick();
    obstacles.tick();
    counts.push(obstacles.items.length);
  }
  expect(counts[Math.round(length * 0.25) - 2]).toBe(0);
  expect(counts[length - 1]).toBeGreaterThan(0);
  // they come one after the other: the count never goes down while the earthquake runs, and rises in steps
  for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeGreaterThanOrEqual(counts[i - 1]!);
  expect(new Set(counts).size).toBeGreaterThan(2);
  // the shaking is still on after the last damage
  expect(effects[effects.length - 1]!.tick).toBeLessThan(length - Math.round(length * 0.3));
});

it("the damage is road work, heavy traffic, a puddle or an accident, on the right lanes, source quake", () => {
  const { quakes, obstacles, board } = setup();
  board.connected = false;
  quakes.quake(10, -1);
  run(quakes, obstacles, 5 * TPS);
  const items = obstacles.items;
  expect(items.length).toBeGreaterThan(10);
  for (const o of items) {
    expect(o.source).toBe("quake");
    expect(["road_work", "heavy_traffic", "puddle", "accident"]).toContain(o.type);
    if (o.type === "road_work" || o.type === "heavy_traffic") expect(o.lane).toBe(0);
    else expect([1, 2, 3, 4]).toContain(o.lane);
    expect(o.pos).toBeGreaterThanOrEqual(0.15);
    expect(o.pos).toBeLessThanOrEqual(0.85);
  }
  expect(new Set(items.map((o) => o.type)).size).toBeGreaterThan(2);
});

it("the same earthquake in the same game gives the same damage; another zone or strength gives another", () => {
  const damage = (mag: number, zone: number) => {
    const { quakes, board } = setup();
    board.connected = false;
    quakes.quake(mag, zone);
    return JSON.stringify(quakes.active!.effects);
  };
  expect(damage(10, 4)).toBe(damage(10, 4));
  expect(damage(10, 4)).not.toBe(damage(9, 4));
  expect(damage(10, -1)).not.toBe(damage(10, 4));
});

it("a stronger earthquake hits more roads than a light one", () => {
  const hits = (mag: number) => {
    let total = 0;
    for (let i = 0; i < 20; i++) {
      const { quakes, board, obstacles } = setup();
      board.connected = false;
      run(quakes, obstacles, i * 7); // another start tick gives another seed
      quakes.quake(mag, -1);
      total += quakes.active!.effects.length;
    }
    return total;
  };
  expect(hits(10)).toBeGreaterThan(hits(1) * 1.3);
});

it("a smaller radius reaches fewer roads, and a road just outside stays whole", () => {
  const { quakes, obstacles } = setup();
  quakes.onBoardEvent(hit(4.99, 4)); // radius 49.9 m: the middles are 50 m away
  expect(quakes.active?.roads).toStrictEqual([]);
  run(quakes, obstacles, 5 * TPS);
  expect(obstacles.items).toHaveLength(0);
});

it("a road that is closed already keeps its road work (and gets no second one)", () => {
  const { quakes, obstacles, board } = setup();
  board.connected = false;
  for (const id of PLAN.segments.map((s) => s.id)) obstacles.closeRoad(id); // the admin: 30 s, source admin
  run(quakes, obstacles, 10);
  quakes.quake(10, -1);
  run(quakes, obstacles, 5 * TPS);
  const roadWork = obstacles.items.filter((o) => o.type === "road_work");
  expect(roadWork).toHaveLength(60);
  expect(roadWork.every((o) => o.source === "admin")).toBe(true);
});

it("closeRoad without options works as before; with options it takes the end time and the source", () => {
  const { obstacles } = setup();
  obstacles.closeRoad(3);
  obstacles.closeRoad(4, { durationTicks: 10, source: "quake" });
  expect(obstacles.items.map((o) => [o.segment, o.source, o.endTick])).toStrictEqual([
    [3, "admin", 30 * TPS],
    [4, "quake", 10],
  ]);
});

it("the damage goes away one by one, each after about quake.road_close_s from its own start", () => {
  const { quakes, obstacles, params, board } = setup();
  board.connected = false;
  params.set("quake.road_close_s", 10);
  quakes.quake(8, -1);
  const effects = quakes.active!.effects;
  expect(effects.length).toBeGreaterThan(3);
  for (const e of effects) {
    expect(e.durationTicks).toBeGreaterThanOrEqual(5 * TPS); // 0.5 × 10 s
    expect(e.durationTicks).toBeLessThanOrEqual(15 * TPS); // 1.5 × 10 s
  }
  const counts: number[] = [];
  for (let t = 0; t < 5 * TPS + 16 * TPS; t++) {
    quakes.tick();
    obstacles.tick();
    counts.push(obstacles.items.length);
  }
  const top = Math.max(...counts);
  expect(top).toBeGreaterThan(3);
  expect(counts[5 * TPS - 1]).toBe(top); // all of them are there when the earthquake ends
  expect(counts[counts.length - 1]).toBe(0); // and all gone 16 s later
  const steps = new Set(counts.slice(5 * TPS)).size;
  expect(steps).toBeGreaterThan(2); // they end at different times, not all together
});

// ---- time ----

it("the earthquake lasts quake.duration_s of game time and then ends", () => {
  const { quakes } = setup();
  quakes.onBoardEvent(hit(7, 4));
  expect(quakes.active).toMatchObject({ startTick: 0, endTick: 5 * TPS });
  for (let i = 0; i < 5 * TPS - 1; i++) expect(quakes.tick()).toBeNull();
  expect(quakes.active).not.toBeNull();
  const ended = quakes.tick();
  expect(ended?.source).toBe("hand");
  expect(quakes.active).toBeNull();
});

it("after an earthquake the board starts no new one for quake.hit_gap_s; the admin button does", () => {
  const { quakes, obstacles, board, params } = setup();
  quakes.onBoardEvent(hit(7, 4));
  run(quakes, obstacles, 5 * TPS);
  expect(quakes.active).toBeNull();
  const sent = board.sent.length;
  expect(quakes.onBoardEvent(hit(7, 4))).toBe(false);
  run(quakes, obstacles, 10 * TPS - 1);
  expect(quakes.onBoardEvent(hit(7, 4))).toBe(false); // hits in between do not make the wait longer
  expect(board.sent).toHaveLength(sent); // and the motors stay still
  run(quakes, obstacles, 1);
  expect(quakes.onBoardEvent(hit(7, 4))).toBe(true);
  run(quakes, obstacles, 5 * TPS);
  expect(quakes.quake(5, -1)).toStrictEqual({ ok: true });
  expect(quakes.onBoardEvent(hit(5, 4, "motors"))).toBe(true);
  run(quakes, obstacles, 5 * TPS);
  params.set("quake.hit_gap_s", 0);
  expect(quakes.onBoardEvent(hit(7, 4))).toBe(true);
});

it("a new game does not wait for the earthquake of the last one", () => {
  const { quakes, obstacles } = setup();
  quakes.onBoardEvent(hit(7, 4));
  run(quakes, obstacles, 5 * TPS);
  quakes.clear();
  expect(quakes.onBoardEvent(hit(7, 4))).toBe(true);
});

it("the length of the earthquake follows quake.duration_s", () => {
  const { quakes, params } = setup();
  params.set("quake.duration_s", 8);
  quakes.onBoardEvent(hit(7, 4));
  expect(quakes.active?.endTick).toBe(8 * TPS);
  for (let i = 0; i < 8 * TPS - 1; i++) quakes.tick();
  expect(quakes.active).not.toBeNull();
  quakes.tick();
  expect(quakes.active).toBeNull();
});

it("a pause stops the time of the earthquake", () => {
  const { quakes, clock } = setup();
  quakes.onBoardEvent(hit(7, 4));
  for (let i = 0; i < 100; i++) quakes.tick();
  clock.clockRunning = false;
  for (let i = 0; i < 1000; i++) expect(quakes.tick()).toBeNull();
  expect(quakes.active).not.toBeNull();
  expect(quakes.ticks).toBe(100);
  clock.clockRunning = true;
  for (let i = 0; i < 49; i++) quakes.tick();
  expect(quakes.active).not.toBeNull();
  quakes.tick();
  expect(quakes.active).toBeNull();
});

it("an earthquake can start in a pause; its time starts when the game goes on", () => {
  const { quakes, clock, players } = setup();
  clock.clockRunning = false;
  players[0] = { x: 250, z: 250, fallen: false };
  quakes.onBoardEvent(hit(7, 4));
  expect(quakes.active).not.toBeNull();
  expect(quakes.takeFalls()).toStrictEqual([0]);
  quakes.tick();
  expect(quakes.ticks).toBe(0);
});

// ---- one earthquake at a time ----

it("a second event during an earthquake is ignored; after the end the next one counts", () => {
  const { quakes, obstacles, players, params } = setup();
  params.set("quake.hit_gap_s", 0);
  quakes.onBoardEvent(hit(7, 4));
  const first = quakes.active;
  players[0] = { x: 100, z: 100, fallen: false }; // would fall in the second one
  expect(quakes.onBoardEvent(hit(10, 0, "motors"))).toBe(false);
  expect(quakes.active).toBe(first);
  expect(quakes.takeFalls()).toStrictEqual([]);
  expect(quakes.active?.effects).toBe(first?.effects);
  run(quakes, obstacles, 5 * TPS);
  expect(quakes.active).toBeNull();
  expect(quakes.onBoardEvent(hit(10, 0, "motors"))).toBe(true);
  expect(quakes.takeFalls()).toStrictEqual([0]);
});

it("the admin button during an earthquake is refused and sends no further vibrate command", () => {
  const { quakes, board } = setup();
  quakes.onBoardEvent(hit(7, 4));
  const before = board.sent.length;
  expect(quakes.quake(5, 4)).toStrictEqual({ ok: false, error: "quake_active" });
  expect(board.sent).toHaveLength(before);
});

it("a hit by hand shakes the board too, once, and the event of the motors starts nothing new", () => {
  const { quakes, board } = setup();
  expect(quakes.onBoardEvent(hit(7, 4))).toBe(true);
  expect(board.sent).toStrictEqual([{ mask: 15, duty: 1, ms: 5000, ramp_ms: 200 }]);
  expect(quakes.onBoardEvent(hit(6, 4, "motors"))).toBe(false);
  expect(quakes.onBoardEvent(hit(6, 4))).toBe(false);
  expect(board.sent).toHaveLength(1);
  expect(quakes.active).toMatchObject({ source: "hand", magnitude: 7 });
});

it("a hit sends no second vibrate command after the admin button, and none without a board", () => {
  const a = setup();
  a.quakes.quake(5, 4);
  expect(a.quakes.onBoardEvent(hit(7, 4))).toBe(true);
  expect(a.board.sent).toHaveLength(1);
  const b = setup();
  b.board.connected = false;
  expect(b.quakes.onBoardEvent(hit(7, 4))).toBe(true);
  expect(b.board.sent).toHaveLength(0);
});

// ---- the admin button and the board ----

it("with a board, the admin button sends the vibrate command and starts nothing itself", () => {
  const { quakes, board } = setup();
  expect(quakes.quake(7, 4)).toStrictEqual({ ok: true });
  expect(board.sent).toStrictEqual([{ mask: 15, duty: 1, ms: 5000, ramp_ms: 200 }]);
  expect(quakes.active).toBeNull();
  // the motors shake the board, the board reports it, and that event starts the earthquake
  // with the strength and zone of the button
  expect(quakes.onBoardEvent(hit(6, 4, "motors"))).toBe(true);
  expect(quakes.active).toMatchObject({ source: "motors", magnitude: 7, zone: 4, radius: 70 });
});

it("a whole-board admin earthquake stays whole-board when the motors answer from the middle", () => {
  const { quakes } = setup();
  quakes.quake(5, -1);
  expect(quakes.onBoardEvent(hit(5, 4, "motors"))).toBe(true);
  expect(quakes.active).toMatchObject({ source: "motors", zone: -1, radius: 360 });
});

it("a motor event without a waiting admin button uses its own strength and zone", () => {
  const { quakes } = setup();
  expect(quakes.onBoardEvent(hit(6, 2, "motors"))).toBe(true);
  expect(quakes.active).toMatchObject({ source: "motors", magnitude: 6, zone: 2 });
});

it("the vibrate command uses the motor of a corner zone, and all four motors elsewhere", () => {
  const masks = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8].map((zone) => {
    const { quakes, board } = setup();
    quakes.quake(5, zone);
    return board.sent[0]?.mask;
  });
  expect(masks).toStrictEqual([15, 1, 15, 2, 15, 15, 15, 4, 15, 8]);
});

it("the motors run at full power for any strength; the time follows the parameter", () => {
  const { quakes, board, params } = setup();
  params.set("quake.strength", 2);
  params.set("quake.duration_s", 12);
  quakes.quake(1, 4);
  quakes.clear();
  quakes.quake(9, 4);
  expect(board.sent.map((c) => [c.duty, c.ms])).toStrictEqual([[1, 12000], [1, 12000]]);
});

it("without a connected board the admin button starts the earthquake at once", () => {
  const { quakes, board, players } = setup();
  board.connected = false;
  players[1] = { x: 260, z: 250, fallen: false };
  expect(quakes.quake(7, 4)).toStrictEqual({ ok: true });
  expect(board.sent).toHaveLength(0);
  expect(quakes.active).toMatchObject({ source: "admin", radius: 70 });
  expect(quakes.takeFalls()).toStrictEqual([1]);
});

it("a board that refuses the command is like no board", () => {
  const { quakes, board } = setup();
  board.accepts = false;
  expect(quakes.quake(7, 4)).toStrictEqual({ ok: true });
  expect(quakes.active?.source).toBe("admin");
});

it("wrong values start nothing and send nothing", () => {
  const { quakes, board, obstacles } = setup();
  for (const [m, z] of [[11, 4], [-1, 4], [Number.NaN, 4], [5, 9], [5, -2], [5, 1.5]] as const) {
    expect(quakes.quake(m, z)).toStrictEqual({ ok: false, error: "bad_args" });
  }
  expect(quakes.onBoardEvent(hit(5, -1))).toBe(false); // a board never names the whole board
  expect(quakes.onBoardEvent({ ...hit(5, 4), source: "admin" as never })).toBe(false);
  expect(quakes.onBoardEvent(hit(11, 4))).toBe(false);
  expect(quakes.active).toBeNull();
  expect(board.sent).toHaveLength(0);
  expect(obstacles.items).toHaveLength(0);
});

it("Quakes fits the quake command of HazardControl", () => {
  const { quakes } = setup();
  const control: Pick<HazardControl, "quake"> = quakes;
  expect(control.quake(7, 4)).toStrictEqual({ ok: true });
});

it("clear() ends the earthquake and starts the time again", () => {
  const { quakes, players } = setup();
  players[0] = { x: 250, z: 250, fallen: false };
  quakes.onBoardEvent(hit(7, 4));
  run(quakes, new ObstacleList({ params: new FakeParams(), clock: new FakeClock() }), 30);
  quakes.clear();
  expect(quakes.active).toBeNull();
  expect(quakes.ticks).toBe(0);
  expect(quakes.takeFalls()).toStrictEqual([]);
});

it("the same events give the same earthquake every time", () => {
  const once = () => {
    const { quakes, obstacles, players } = setup();
    players[0] = { x: 250, z: 250, fallen: false };
    players[3] = { x: 300, z: 280, fallen: false };
    quakes.onBoardEvent(hit(7, 4));
    run(quakes, obstacles, 40);
    return { q: quakes.active, falls: quakes.takeFalls(), o: obstacles.items, v: obstacles.version };
  };
  expect(once()).toStrictEqual(once());
});

// ---- K11: the board took the command but sends no event ----

it("when the board sends no event in BOARD_WAIT_S, the admin button's earthquake starts anyway", () => {
  const { quakes, obstacles, players } = setup();
  players[1] = { x: 260, z: 250, fallen: false };
  expect(quakes.quake(7, 4)).toStrictEqual({ ok: true });
  const wait = Math.round(BOARD_WAIT_S * TPS);
  run(quakes, obstacles, wait - 1);
  expect(quakes.active).toBeNull();
  run(quakes, obstacles, 1);
  expect(quakes.active).toMatchObject({ source: "admin", magnitude: 7, zone: 4, radius: 70 });
  expect(quakes.takeFalls()).toStrictEqual([1]);
});

it("a board event in time starts the earthquake once; no second one after the wait", () => {
  const { quakes, obstacles } = setup();
  quakes.quake(7, 4);
  run(quakes, obstacles, 5);
  expect(quakes.onBoardEvent(hit(7, 4, "motors"))).toBe(true);
  const started = quakes.active;
  run(quakes, obstacles, Math.round(BOARD_WAIT_S * TPS) + 5);
  expect(quakes.active).toBe(started);
});

it("while the board is asked to shake, a second admin button is refused", () => {
  const { quakes, board } = setup();
  quakes.quake(7, 4);
  expect(quakes.quake(5, 2)).toStrictEqual({ ok: false, error: "quake_active" });
  expect(board.sent).toHaveLength(1);
});

it("the wait counts only while the game clock runs, and clear() forgets it", () => {
  const { quakes, obstacles, clock } = setup();
  quakes.quake(7, 4);
  clock.clockRunning = false;
  run(quakes, obstacles, 200);
  expect(quakes.active).toBeNull();
  quakes.clear();
  clock.clockRunning = true;
  run(quakes, obstacles, 200);
  expect(quakes.active).toBeNull();
});

// ---- the motorcycles shake first and fall near the end (quake.fall_at) ----

it("with quake.fall_at 0.8 nobody falls at the start; the players inside fall at 80 % of the earthquake", () => {
  const { quakes, players, penalties, params, clock, obstacles } = setup();
  params.set("quake.fall_at", 0.8);
  clock.clockRunning = true;
  players[0] = { x: 250, z: 250, fallen: false };
  quakes.onBoardEvent(hit(7, 4)); // 5 s = 150 ticks, so the fall is at tick 120
  expect(quakes.takeFalls()).toStrictEqual([]);
  expect(penalties.players()).toStrictEqual([]);
  run(quakes, obstacles, 119);
  expect(quakes.takeFalls()).toStrictEqual([]);
  run(quakes, obstacles, 1);
  expect(quakes.takeFalls()).toStrictEqual([0]);
  expect(quakes.active?.falls).toStrictEqual([0]);
  expect(penalties.remainingTicks(0)).toBe(3 * TPS);
  run(quakes, obstacles, 30);
  expect(quakes.active).toBeNull();
  expect(quakes.takeFalls()).toStrictEqual([]); // once only
});

it("only who is inside the area at the moment of the fall falls: riding out of it saves the player", () => {
  const { quakes, players, params, clock, obstacles } = setup();
  params.set("quake.fall_at", 0.8);
  clock.clockRunning = true;
  players[0] = { x: 250, z: 250, fallen: false };
  players[1] = { x: 250, z: 250, fallen: false };
  quakes.onBoardEvent(hit(7, 4));
  run(quakes, obstacles, 60);
  players[1] = { x: 400, z: 250, fallen: false }; // 150 m from the centre, the radius is 70 m
  players[2] = { x: 260, z: 250, fallen: false }; // rode in during the shaking
  run(quakes, obstacles, 60);
  expect(quakes.takeFalls()).toStrictEqual([0, 2]);
});
