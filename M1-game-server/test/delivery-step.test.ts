// Deliveries (M1-3) in the game loop (I6, #161): roster, world state, scores, game clock.
import { describe, expect, it } from "vitest";
import { RealDeliveryStep } from "../src/delivery/index.js";
import { SeededRng } from "../src/loop/rng.js";
import { noopAdmin, noopHazards, runTick, type M3Proxy, type TickDeps } from "../src/loop/tick.js";
import { emptyTickInput, type Pose, type TickInput } from "../src/loop/types.js";
import { Match } from "../src/match/match.js";
import { matchControl, RealMatchStep } from "../src/match/match-step.js";
import { createInitialWorld, defaultPose, MAX_PLAYERS } from "../src/state/world.js";
import { buildBoardState } from "../src/state/state-builder.js";
import { FakeParams, PLAN } from "./delivery-fakes.js";

function setup(travelTimes: number[][] = [], countdownTicks = 1) {
  const world = createInitialWorld();
  const match = new Match({ countdownTicks, gameTicks: 3000 });
  const poses: Pose[] = Array.from({ length: MAX_PLAYERS }, () => defaultPose());
  // M3 stand-in: the motorcycles are where the test puts them.
  const m3: M3Proxy = {
    traffic: () => ({ npcCars: [], botControls: [], travelTimes, trafficMetrics: { npcCount: 0, meanNpcSpeed: 0, botRouteChanges: 0 } }),
    physics: () => ({ poses: poses.map((p) => ({ ...p })), collisions: [], falls: [] }),
  };
  const delivery = new RealDeliveryStep({ plan: PLAN, params: new FakeParams(), roster: () => match.roster });
  const deps: TickDeps = {
    admin: noopAdmin,
    match: new RealMatchStep(match),
    delivery,
    hazards: noopHazards,
    m3,
    hooks: [delivery],
  };
  const rng = new SeededRng(3);
  const tick = (input: Partial<TickInput> = {}) => runTick(world, { ...emptyTickInput(), ...input }, rng, deps);
  const control = matchControl(match, world);
  const place = (no: number, x: number, z: number, speed = 0) => {
    poses[no] = { ...poses[no]!, x, z, speed };
  };
  return { world, match, delivery, tick, control, place };
}

/** One person on team 0, the game running. */
function playing(travelTimes?: number[][]) {
  const s = setup(travelTimes);
  s.tick({ joins: [{ playerKey: "a", playerNo: 0, team: 0, name: "Ayşe" }] });
  expect(s.control.start(0).ok).toBe(true);
  s.tick();
  s.tick();
  expect(s.world.phase).toBe("playing");
  return s;
}

describe("RealDeliveryStep", () => {
  it("shows the packages of the start already in the countdown, and none in the lobby", () => {
    const s = setup([], 5);
    s.tick({ joins: [{ playerKey: "a", playerNo: 0, team: 0, name: "Ayşe" }] });
    expect(s.world.phase).toBe("lobby");
    expect(s.world.queues).toEqual([]);
    s.control.start(0);
    const seen: (number | undefined)[] = [];
    for (let i = 0; i < 4 && s.world.phase !== "playing"; i++) {
      s.tick();
      if (s.world.phase === "countdown") seen.push(s.world.queues?.[0]?.waiting);
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([3])); // game.queue_start
  });

  it("gives a package at the own store and points after the delivery", () => {
    const s = playing();
    const store = PLAN.stores[0]!.pickup;
    expect(s.world.deliveries[0]!.hasPackage).toBe(false);
    expect(s.world.deliveries[0]!.compassTarget).toEqual({ x: store.x, z: store.z });

    s.place(0, store.x, store.z);
    s.tick();
    const d = s.world.deliveries[0]!;
    expect(d.hasPackage).toBe(true);
    expect(d.targetPoint).toBeGreaterThanOrEqual(0);
    expect(d.targetPoints).toBeGreaterThan(100);
    expect(s.delivery.lastEvents).toContainEqual(expect.objectContaining({ type: "picked_up", player: 0 }));

    // Ride there in two steps, then stop on the point.
    const target = d.compassTarget;
    s.place(0, (store.x + target.x) / 2, store.z, 8);
    s.tick();
    s.place(0, target.x, target.z, 8);
    s.tick();
    expect(s.world.deliveries[0]!.hasPackage).toBe(true); // still moving
    s.tick(); // same place, still too fast
    s.place(0, target.x, target.z, 0);
    s.tick();
    expect(s.world.deliveries[0]!.hasPackage).toBe(false);
    expect(s.world.scores[0]!.score).toBe(d.targetPoints);
    expect(s.world.scores.slice(1).every((t) => t.score === 0)).toBe(true);

    const [done] = s.delivery.takeDone();
    expect(done).toMatchObject({ player: 0, team: 0, points: d.targetPoints });
    expect(done!.time_s).toBeCloseTo(4 / 30);
    const half = Math.abs(target.x - store.x) / 2;
    expect(done!.distance_m).toBeCloseTo(half + Math.hypot(half, target.z - store.z));
    expect(s.delivery.takeDone()).toEqual([]);

    // The match ends with the points of the world: team 0 wins.
    s.control.end();
    s.tick();
    expect(s.world.phase).toBe("ended");
  });

  it("uses the travel times of M3 when they come", () => {
    // Every point 1000 s away except candidate index 5: the near half then holds it.
    const row = PLAN.delivery_candidates.map((_, i) => (i === 5 ? 1 : 1000));
    const s = playing([row, row, row, row]);
    const store = PLAN.stores[0]!.pickup;
    s.place(0, store.x, store.z);
    s.tick();
    const d = s.world.deliveries[0]!;
    expect(d.hasPackage).toBe(true);
    expect([1, 1000].map((t) => Math.round(100 + 2 * t))).toContain(d.targetPoints);
  });

  it("flashes the LED for a second after Find me and waits before the next one", () => {
    const s = playing();
    s.tick({ findMe: [{ player: 0 }] });
    expect(s.world.deliveries[0]!.findMeFlash).toBe(true);
    expect(s.world.deliveries[0]!.findMeCooldown).toBe(5 * 30);
    expect(buildBoardState(s.world).players.find((p) => p.no === 0)!.findMe).toBe(true);
    expect(s.delivery.lastEvents).toContainEqual({ type: "find_me", player: 0 });

    for (let i = 0; i < 30; i++) s.tick();
    expect(s.world.deliveries[0]!.findMeFlash).toBe(false);
    expect(buildBoardState(s.world).players.find((p) => p.no === 0)!.findMe).toBe(false);
    s.tick({ findMe: [{ player: 0 }] }); // too early
    expect(s.delivery.lastEvents).toEqual([]);
  });

  it("gives packages to bots too, and a new game starts with nothing", () => {
    const s = setup();
    expect(s.control.start(2).ok).toBe(true);
    s.tick();
    s.tick();
    const bots = s.match.roster.map((p) => p.playerNo);
    expect(bots).toHaveLength(2);
    for (const no of bots) {
      const store = PLAN.stores[s.world.players[no]!.team]!.pickup;
      s.place(no, store.x, store.z);
    }
    s.tick();
    expect(bots.every((no) => s.world.deliveries[no]!.hasPackage)).toBe(true);
    // Two players never get the same point.
    expect(new Set(bots.map((no) => s.world.deliveries[no]!.targetPoint)).size).toBe(2);

    s.control.reset();
    s.tick();
    expect(s.world.phase).toBe("lobby");
    expect(s.world.deliveries.every((d) => !d.hasPackage && d.targetPoint === -1)).toBe(true);
    expect(s.world.scores.every((t) => t.score === 0)).toBe(true);
  });
});
