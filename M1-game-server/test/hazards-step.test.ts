// M1-4 in the game loop: `createHazards` with the real `runTick`, the real parameters of M1-5
// and a small scripted M3 that stands in for the physics.
import { describe, expect, it } from "vitest";
import { AdminHandler } from "../src/admin/admin.js";
import { PARAMS } from "../src/admin/param-list.js";
import { ParamRegistry } from "../src/admin/params.js";
import { createHazards } from "../src/hazards/hazards-step.js";
import { GameLoop } from "../src/loop/game-loop.js";
import { SeededRng } from "../src/loop/rng.js";
import { noopAdmin, noopDelivery, noopMatch, type M3Proxy, type MatchStep, type TickDeps } from "../src/loop/tick.js";
import {
  emptyTickInput,
  type BoardEvent,
  type FallEvent,
  type PhysicsOutput,
  type PhysicsRequest,
  type Pose,
  type TickInput,
  type TrafficOutput,
} from "../src/loop/types.js";
import { GameRecorder, parseRecording } from "../src/state/recorder.js";
import { buildGameState } from "../src/state/state-builder.js";
import { createInitialWorld, defaultPose, MAX_PLAYERS, TICK_RATE, type WorldState } from "../src/state/world.js";
import { PLAN } from "./delivery-fakes.js";
import { FakeBoard } from "./hazards-fakes.js";

/** A scripted M3: the poses are what the test sets; falls and stand ups of M1 are applied like M3 does. */
class ScriptedM3 implements M3Proxy {
  poses: Pose[] = Array.from({ length: MAX_PLAYERS }, () => defaultPose());
  /** Falls that M3 itself reports in the next physics step. */
  reportFalls: FallEvent[] = [];
  readonly requests: { falls: number[]; standUp: number[]; quake: boolean; obstacles: number }[] = [];

  traffic(): TrafficOutput {
    return { npcCars: [], botControls: [], travelTimes: [], trafficMetrics: { npcCount: 0, meanNpcSpeed: 0, botRouteChanges: 0 } };
  }

  physics(req: PhysicsRequest): PhysicsOutput {
    this.requests.push({ falls: [...req.falls], standUp: [...req.standUp], quake: req.quake !== null, obstacles: req.obstacles.length });
    for (const no of req.falls) this.poses[no]!.fallen = true; // M1 already knows these falls: no event comes back
    for (const no of req.standUp) this.poses[no]!.fallen = false;
    const falls = this.reportFalls;
    this.reportFalls = [];
    for (const f of falls) this.poses[f.player]!.fallen = true;
    return { poses: this.poses.map((p) => ({ ...p })), collisions: [], falls };
  }
}

function setup(options: { rates?: number; seed?: number; fallAt?: number } = {}) {
  const params = new ParamRegistry(PARAMS);
  // No random obstacles unless a test asks for them.
  for (const t of ["heavy_traffic", "road_work", "accident", "puddle"]) params.set(`obstacles.${t}.rate_per_min`, options.rates ?? 0);
  // These tests look at the fall at the start of the earthquake; the fall near the end has its own tests.
  params.set("quake.fall_at", options.fallAt ?? 0);
  // A small area, so that some players are outside it. At the start values an earthquake reaches everybody.
  params.set("quake.min_magnitude", 0);
  params.set("quake.radius_per_mag_m", 10);
  const board = new FakeBoard();
  board.connected = false;
  const hazards = createHazards({ params, plan: PLAN, board });
  const m3 = new ScriptedM3();
  let toLobby = false;
  const match: MatchStep = {
    update(w) {
      if (toLobby) {
        w.phase = "lobby";
        toLobby = false;
      }
    },
  };
  const deps: TickDeps = { admin: noopAdmin, match, delivery: noopDelivery, hazards: hazards.step, m3, hooks: [] };
  const world = createInitialWorld();
  world.phase = "playing";
  const rng = new SeededRng(options.seed ?? 7);
  const loop = new GameLoop(world, rng, deps);
  /** Puts a player somewhere: in the scripted M3 and in the world (which holds the poses of the last step). */
  const place = (no: number, pose: Partial<Pose>) => {
    m3.poses[no] = { ...defaultPose(), ...pose };
    world.poses[no] = { ...m3.poses[no]! };
  };
  return {
    params, board, hazards, m3, world, loop, deps, rng, place,
    run: (ticks: number, input?: (tick: number) => TickInput) => loop.runSync(ticks, input),
    toLobby: () => { toLobby = true; },
  };
}

const quakeEvent = (over: Partial<BoardEvent> = {}): BoardEvent => ({ source: "motors", magnitude: 7, zone: 4, confidence: 0.9, ...over });
const inputWith = (e: BoardEvent): TickInput => ({ ...emptyTickInput(), boardEvents: [e] });

describe("earthquake in the loop", () => {
  it("a board event drops the players in the radius to M3 in the same tick, with one penalty each", () => {
    const t = setup();
    t.place(0, { x: 250, z: 250  }); // in the centre
    t.place(1, { x: 300, z: 250  }); // 50 m
    t.place(2, { x: 100, z: 100  }); // far away
    t.run(1, () => inputWith(quakeEvent())); // radius 10 m per strength step × 7 = 70 m
    expect(t.m3.requests[0]!.falls).toStrictEqual([0, 1]);
    expect(t.m3.requests[0]!.quake).toBe(true); // the area of the earthquake is in the same request as the falls
    expect(t.world.penaltyTicks.slice(0, 3)).toStrictEqual([89, 89, 0]); // 3 s = 90 ticks, one counted in this tick
    expect(t.world.quake).toMatchObject({ active: true, centerX: 250, centerZ: 250, radius: 70, magnitude: 7 });
  });

  it("M3 gets the earthquake area at once; the roads are hit later, a part of them, with different things", () => {
    const t = setup();
    expect(t.hazards.control.quake(8, -1)).toStrictEqual({ ok: true });
    t.run(2);
    expect(t.m3.requests[0]!.quake).toBe(true);
    expect(t.m3.requests[1]!.quake).toBe(true);
    expect(t.world.obstacles).toHaveLength(0); // the board shakes first
    expect(t.m3.requests[1]!.obstacles).toBe(0);
    t.run(10 * TICK_RATE * 0.7); // past 65% of the 10 s of the earthquake: all the damage is there
    const items = t.world.obstacles;
    expect(items.length).toBeGreaterThan(5);
    expect(items.length).toBeLessThan(60);
    expect(items.every((o) => o.source === "quake")).toBe(true);
    expect(new Set(items.map((o) => o.type)).size).toBeGreaterThan(2);
    expect(t.world.obstacleVersion).toBeGreaterThan(0);
    expect(t.world.quake).not.toBeNull(); // and the shaking goes on
    expect(t.m3.requests[t.m3.requests.length - 1]!.obstacles).toBe(items.length);
  });

  it("the earthquake ends after quake.duration_s and its damage goes away one by one after quake.road_close_s", () => {
    const t = setup();
    t.params.set("quake.duration_s", 4);
    t.params.set("quake.road_close_s", 10);
    t.hazards.control.quake(8, -1);
    t.run(1);
    const startVersion = t.world.obstacleVersion;
    t.run(4 * TICK_RATE - 2);
    expect(t.world.quake).not.toBeNull();
    t.run(1);
    expect(t.world.quake).toBeNull();
    const atEnd = t.world.obstacles.length;
    expect(atEnd).toBeGreaterThan(5);
    // a damage stays 0.5 to 1.5 × 10 s from its own start (1 s to 2.6 s into the earthquake)
    const counts: number[] = [atEnd];
    for (let i = 0; i < 16 * TICK_RATE; i++) {
      t.run(1);
      counts.push(t.world.obstacles.length);
    }
    expect(counts[counts.length - 1]).toBe(0);
    expect(new Set(counts).size).toBeGreaterThan(2); // gone in steps, not all together
    for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeLessThanOrEqual(counts[i - 1]!);
    expect(t.world.obstacleVersion).toBeGreaterThan(startVersion);
  });

  it("a second board event during the earthquake changes nothing", () => {
    const t = setup();
    t.place(4, { x: 100, z: 100  });
    t.run(1, () => inputWith(quakeEvent()));
    t.run(5, () => inputWith(quakeEvent({ source: "hand", magnitude: 10, zone: 0 })));
    expect(t.m3.requests.every((r) => !r.falls.includes(4))).toBe(true);
    expect(t.world.quake).toMatchObject({ centerX: 250, radius: 70 });
  });

  it("board events are dropped outside of the running game", () => {
    const t = setup();
    t.world.phase = "paused";
    t.run(5, () => inputWith(quakeEvent()));
    t.world.phase = "playing";
    t.run(1);
    expect(t.world.quake).toBeNull();
    expect(t.m3.requests.at(-1)!.falls).toStrictEqual([]);
  });

  it("the admin button starts the motors of the board when it is connected, and the answer of the board starts the earthquake", () => {
    const t = setup();
    t.board.connected = true;
    t.run(1);
    expect(t.hazards.control.quake(7, 4)).toStrictEqual({ ok: true });
    expect(t.board.sent).toHaveLength(1);
    t.run(1);
    expect(t.world.quake).toBeNull();
    t.run(1, () => inputWith(quakeEvent()));
    expect(t.world.quake).not.toBeNull();
  });

  it("without a board the admin button starts the earthquake in the next tick of the game", () => {
    const t = setup();
    t.run(1);
    t.place(0, { x: 250, z: 250  });
    expect(t.hazards.control.quake(7, 4)).toStrictEqual({ ok: true });
    t.run(1);
    expect(t.m3.requests.at(-1)!.falls).toStrictEqual([0]);
    expect(t.world.quake).not.toBeNull();
  });
});

describe("penalties in the loop", () => {
  it("the player stands up once, penalty_s after the fall", () => {
    const t = setup();
    t.place(0, { x: 250, z: 250  });
    t.run(1, () => inputWith(quakeEvent()));
    t.run(3 * TICK_RATE + 5);
    const standUps = t.m3.requests.map((r, i) => (r.standUp.includes(0) ? i : -1)).filter((i) => i >= 0);
    expect(standUps).toStrictEqual([90]); // fell in request 0; stands up in the request 90 ticks later
    expect(t.m3.poses[0]!.fallen).toBe(false);
    expect(t.world.penaltyTicks[0]).toBe(0);
  });

  it("a fall that M3 reports is one penalty of game.penalty_s", () => {
    const t = setup();
    t.params.set("game.penalty_s", 2);
    t.run(3);
    t.m3.reportFalls = [{ player: 3, cause: "collision", impactSpeed: 9 }];
    t.run(1);
    expect(t.world.penaltyTicks[3]).toBe(2 * TICK_RATE - 1);
    t.run(2 * TICK_RATE - 1);
    expect(t.m3.requests.filter((r) => r.standUp.includes(3))).toHaveLength(0); // the request goes in the next tick
    t.run(1);
    expect(t.m3.requests.filter((r) => r.standUp.includes(3))).toHaveLength(1);
  });

  it("the earthquake and the physics drop the same player: one penalty, the count does not start again", () => {
    const t = setup();
    t.place(0, { x: 250, z: 250  });
    t.run(1, () => inputWith(quakeEvent()));
    t.run(9);
    const before = t.world.penaltyTicks[0]!;
    t.m3.reportFalls = [{ player: 0, cause: "quake", impactSpeed: 0 }];
    t.run(1);
    expect(t.world.penaltyTicks[0]).toBe(before - 1);
    t.run(3 * TICK_RATE);
    expect(t.m3.requests.filter((r) => r.standUp.includes(0))).toHaveLength(1);
  });

  it("a player who has fallen is not dropped again by an earthquake", () => {
    const t = setup();
    t.place(0, { x: 250, z: 250, fallen: true  });
    t.run(1, () => inputWith(quakeEvent()));
    expect(t.m3.requests[0]!.falls).toStrictEqual([]);
    expect(t.world.penaltyTicks[0]).toBe(0);
  });
});

describe("ticks of the world", () => {
  it("endTick of an obstacle and the ticks of the earthquake are ticks of world.tick, counted from what is left", () => {
    const t = setup();
    t.params.set("obstacles.puddle.duration_s", 30);
    t.world.tick = 1000; // the game has not started at tick 0 of the world
    t.place(0, { x: 250, z: 250 });
    t.hazards.control.addObstacle({ type: "puddle", segment: 5, lane: 1, pos: 0.5 }); // 30 s = 900 ticks
    t.run(1, () => inputWith(quakeEvent())); // 10 s = 300 ticks
    const o = t.world.obstacles.find((x) => x.segment === 5)!;
    expect(o.endTick).toBe(1000 + 900 - 1); // written in tick 1000, after one tick of its time
    const q = t.world.quake!;
    expect(q.startTick).toBe(1000 - 1); // the earthquake has counted one tick when it is written
    expect(q.endTick).toBe(1000 + 300 - 1);
    t.run(10);
    expect(t.world.obstacles.find((x) => x.segment === 5)!.endTick).toBe(o.endTick); // the same end, tick after tick
    expect(t.world.quake!.endTick).toBe(q.endTick);
  });
});

describe("pause and new game", () => {
  it("in a pause nothing counts: penalties, obstacles, the earthquake and random obstacles stand still", () => {
    const t = setup({ rates: 10 });
    t.place(0, { x: 250, z: 250  });
    t.run(1, () => inputWith(quakeEvent()));
    t.run(20);
    const snapshot = JSON.stringify([t.world.penaltyTicks, t.world.obstacles, t.world.obstacleVersion, t.world.quake]);
    const hazardsTicks = [t.hazards.obstacles.ticks, t.hazards.quakes.ticks];
    t.world.phase = "paused";
    t.run(900);
    expect(JSON.stringify([t.world.penaltyTicks, t.world.obstacles, t.world.obstacleVersion, t.world.quake])).toBe(snapshot);
    expect([t.hazards.obstacles.ticks, t.hazards.quakes.ticks]).toStrictEqual(hazardsTicks);
    t.world.phase = "playing";
    t.run(10);
    expect(t.world.penaltyTicks[0]).toBeLessThan(JSON.parse(snapshot)[0][0]);
  });

  it("going back to the lobby clears obstacles, penalties and the earthquake", () => {
    const t = setup();
    t.place(0, { x: 250, z: 250  });
    t.hazards.control.addObstacle({ type: "puddle", segment: 5, lane: 1, pos: 0.5 });
    t.run(1, () => inputWith(quakeEvent()));
    const version = t.world.obstacleVersion;
    expect(t.world.obstacles.length).toBeGreaterThan(0);
    t.toLobby();
    t.run(1);
    expect(t.world.phase).toBe("lobby");
    expect(t.world.obstacles).toStrictEqual([]);
    expect(t.world.quake).toBeNull();
    expect(t.world.penaltyTicks.every((n) => n === 0)).toBe(true);
    expect(t.world.obstacleVersion).toBeGreaterThan(version);
    expect(t.hazards.penalties.players()).toStrictEqual([]);
    // a new game starts clean: no stand up request is left over
    t.world.phase = "playing";
    t.run(1);
    expect(t.m3.requests.at(-1)!.standUp).toStrictEqual([]);
  });
});

describe("admin control", () => {
  it("fits the admin handler: add, remove, close a road", () => {
    const t = setup();
    const admin = new AdminHandler({
      params: t.params,
      match: { phase: "playing", start: () => ({ ok: true }), setPerTeam: () => ({ ok: true }), pause: () => ({ ok: true }), resume: () => ({ ok: true }), end: () => ({ ok: true }), reset: () => ({ ok: true }) },
      hazards: t.hazards.control,
      network: { newGameCode: () => {} },
      sinks: {},
    });
    t.run(1);
    const add = admin.apply({ id: 1, name: "obstacle_add", args: { type: "puddle", segment: 5, lane: 1, pos: 0.5 } });
    expect(add.reply).toStrictEqual({ t: "reply", id: 1, ok: true });
    expect(admin.apply({ id: 2, name: "road_close", args: { segment: 7 } }).reply.ok).toBe(true);
    t.run(1);
    expect(t.world.obstacles.map((o) => o.segment)).toStrictEqual([5, 7]);
    expect(admin.apply({ id: 3, name: "obstacle_remove", args: { id: 0 } }).reply.ok).toBe(true);
    t.run(1);
    expect(t.world.obstacles.map((o) => o.segment)).toStrictEqual([7]);
  });
});

describe("obstacle ahead", () => {
  function ahead(pose: Partial<Pose>, type: "road_work" | "accident" | "puddle" | "heavy_traffic" = "accident") {
    const t = setup();
    t.place(0, { ...pose  });
    t.run(1);
    return { t, result: t.hazards.control.obstacleAhead(0, type) };
  }

  it("puts the obstacle on the road in front of the motorcycle", () => {
    const { t, result } = ahead({ x: 110, z: 100, heading: 90 }); // east on the road z = 100; 40 m ahead is x = 150
    expect(result).toStrictEqual({ ok: true });
    expect(t.hazards.obstacles.items[0]).toMatchObject({ type: "accident", segment: 6, pos: 0.5, source: "admin" });
    t.run(1);
    expect(t.world.obstacles[0]).toMatchObject({ segment: 6, source: "admin" });
  });

  it("follows the heading: north on a road that runs north-south", () => {
    const { t } = ahead({ x: 100, z: 110, heading: 0 }); // north on x = 100; 40 m ahead is z = 70
    expect(t.hazards.obstacles.items[0]).toMatchObject({ segment: 31, source: "admin" });
    expect(t.hazards.obstacles.items[0]!.pos).toBeCloseTo(0.7, 6);
  });

  it("takes the lane from the side of the road: road work and heavy traffic fill the whole road", () => {
    const lane = (z: number, type: "accident" | "road_work" = "accident") => ahead({ x: 110, z, heading: 90 }, type).t.hazards.obstacles.items[0]!.lane;
    expect(lane(100)).toBe(1); // on the centre line, right-hand side: next to the centre line
    expect(lane(103.6)).toBe(2); // right side of the road (south for east): the outer lane in the direction of the segment
    expect(lane(96.4)).toBe(4); // left side: the other direction, outer lane
    expect(lane(98)).toBe(3);
    expect(lane(103.6, "road_work")).toBe(0);
  });

  it("answers unknown_player for a missing, fallen or waiting player", () => {
    const t = setup();
    t.place(0, { x: 110, z: 100, heading: 90, fallen: true  });
    t.run(1);
    expect(t.hazards.control.obstacleAhead(0, "puddle")).toStrictEqual({ ok: false, error: "unknown_player" });
    expect(t.hazards.control.obstacleAhead(8, "puddle")).toStrictEqual({ ok: false, error: "unknown_player" });
    expect(t.hazards.control.obstacleAhead(-1, "puddle")).toStrictEqual({ ok: false, error: "unknown_player" });
    t.place(1, { x: 110, z: 100, heading: 90  });
    t.m3.reportFalls = [{ player: 1, cause: "collision", impactSpeed: 8 }];
    t.run(2);
    t.m3.poses[1]!.fallen = false; // the pose says it stands, but the penalty still runs
    t.run(1);
    expect(t.hazards.control.obstacleAhead(1, "puddle")).toStrictEqual({ ok: false, error: "unknown_player" });
  });

  it("beside a junction it stands on the road, never on the whole junction", () => {
    const { t, result } = ahead({ x: 0, z: 40, heading: 0 }, "road_work"); // 40 m ahead is exactly the corner of the city
    expect(result).toStrictEqual({ ok: true });
    const { pos } = t.hazards.obstacles.items[0]!;
    expect(Math.min(pos, 1 - pos)).toBeCloseTo(0.07);
  });

  it("a player in the middle of a block still gets the obstacle: nearer and further places on the line are tried", () => {
    const { t, result } = ahead({ x: 50, z: 50, heading: 45 }); // 40 m ahead is 22 m from both roads, 70 m ahead is on the corner
    expect(result).toStrictEqual({ ok: true });
    expect(t.hazards.obstacles.items).toHaveLength(1);
  });

  it("a player 20 m from every road, looking at the middle of a block, still gets it: the road beside the player is used", () => {
    const { t, result } = ahead({ x: 118, z: 191, heading: 0 }); // north: 70 m ahead is 21 m from the road z = 100; the road z = 200 is 9 m away
    expect(result).toStrictEqual({ ok: true });
    expect(t.hazards.obstacles.items).toHaveLength(1);
  });

  it("answers unknown_road when no road is within 15 m of any place on the line ahead", () => {
    const { t, result } = ahead({ x: 900, z: 900, heading: 90 }); // far outside the city
    expect(result).toStrictEqual({ ok: false, error: "unknown_road" });
    expect(t.hazards.obstacles.items).toHaveLength(0);
  });

  it("does not apply the distance rule of the random obstacles: the admin puts it there on purpose", () => {
    const t = setup();
    t.place(0, { x: 110, z: 100, heading: 90  });
    t.place(1, { x: 152, z: 100  }); // another player stands right at the place
    t.run(1);
    expect(t.hazards.control.obstacleAhead(0, "puddle")).toStrictEqual({ ok: true });
  });

  it("before the first tick there is no world, so no player", () => {
    const hazards = createHazards({ params: new ParamRegistry(PARAMS), plan: PLAN, board: new FakeBoard() });
    expect(hazards.control.obstacleAhead(0, "puddle")).toStrictEqual({ ok: false, error: "unknown_player" });
  });
});

describe("the loop with real hazards is deterministic", () => {
  function play(seed: number) {
    const t = setup({ rates: 6, seed });
    t.place(0, { x: 250, z: 250  });
    t.place(1, { x: 20, z: 300  });
    const recorder = new GameRecorder(seed);
    t.deps.hooks.push(recorder, { afterTick: (w) => states.push(JSON.stringify(buildGameState(w))) });
    const states: string[] = [];
    t.run(1200, (tick) => (tick === 100 ? inputWith(quakeEvent()) : emptyTickInput()));
    return { states, ndjson: recorder.toNdjson(), t };
  }

  it("the same seed and the same input give the same game", () => {
    const a = play(11);
    const b = play(11);
    expect(a.states).toStrictEqual(b.states);
    expect(a.t.world.obstacleVersion).toBeGreaterThan(0);
  });

  it("another seed gives other obstacles", () => {
    const a = play(11);
    const c = play(12);
    expect(c.states).not.toStrictEqual(a.states);
  });

  it("a replay of the recorded input gives the same game", () => {
    const a = play(11);
    const { entries } = parseRecording(a.ndjson);
    const t = setup({ rates: 6, seed: 11 });
    t.place(0, { x: 250, z: 250  });
    t.place(1, { x: 20, z: 300  });
    const states: string[] = [];
    t.deps.hooks.push({ afterTick: (w: WorldState) => states.push(JSON.stringify(buildGameState(w))) });
    t.run(entries.length, (tick) => entries[tick]!.input);
    expect(states).toStrictEqual(a.states);
  });
});


describe("an obstacle the admin draws long", () => {
  it("keeps its length (metres along the road) in the list and in the state of the world", () => {
    const t = setup();
    t.run(1);
    expect(t.hazards.control.addObstacle({ type: "puddle", segment: 5, lane: 1, pos: 0.5, length: 31.26 })).toStrictEqual({ ok: true });
    t.run(1);
    expect(t.world.obstacles.find((o) => o.segment === 5)).toMatchObject({ type: "puddle", length: 31.3 });
    expect(t.hazards.control.addObstacle({ type: "puddle", segment: 6, lane: 1, pos: 0.5 })).toStrictEqual({ ok: true });
    t.run(1);
    expect(t.world.obstacles.find((o) => o.segment === 6)).not.toHaveProperty("length"); // none: the usual size
    expect(t.hazards.control.addObstacle({ type: "puddle", segment: 7, lane: 1, pos: 0.5, length: 0 })).toStrictEqual({ ok: true });
    t.run(1);
    expect(t.world.obstacles.find((o) => o.segment === 7)).not.toHaveProperty("length"); // 0 is none too
  });

  it("refuses a negative, endless or too long length", () => {
    const t = setup();
    t.run(1);
    for (const length of [-1, Number.POSITIVE_INFINITY, Number.NaN, 91]) {
      expect(t.hazards.control.addObstacle({ type: "puddle", segment: 5, lane: 1, pos: 0.5, length })).toStrictEqual({ ok: false, error: "bad_length" });
    }
    expect(t.hazards.obstacles.items).toHaveLength(0);
  });
});
