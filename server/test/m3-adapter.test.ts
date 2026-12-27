// I3 (#158): the real M3 behind M1. The M1 loop runs with the real match and the real M3.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ParamRegistry } from "../../M1-game-server/src/admin/params.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { SeededRng } from "../../M1-game-server/src/loop/rng.js";
import { noopAdmin, noopDelivery, noopHazards, runTick, type TickDeps } from "../../M1-game-server/src/loop/tick.js";
import { emptyTickInput, type TickInput } from "../../M1-game-server/src/loop/types.js";
import { Match } from "../../M1-game-server/src/match/match.js";
import { matchControl, RealMatchStep } from "../../M1-game-server/src/match/match-step.js";
import { createInitialWorld } from "../../M1-game-server/src/state/world.js";
import { DEFAULT_PATHS } from "../../M2-network/src/server.js";
import { RealDeliveryStep } from "../../M1-game-server/src/delivery/delivery-step.js";
import { M3Adapter, type M3Plan } from "../src/m3-adapter.js";

const plan: M3Plan = JSON.parse(readFileSync(DEFAULT_PATHS.cityPlanFile, "utf8"));

function game(bots: number, human = true, realDelivery = false) {
  const world = createInitialWorld();
  const match = new Match({ countdownTicks: 1, lostWaitTicks: 30 });
  const params = new ParamRegistry(PARAMS);
  const m3 = new M3Adapter({ plan, roster: () => match.roster, world: () => world, params, seed: 11 });
  // With no delivery a bot stays at its store and waits for a package (and, holding the brake, rolls backwards).
  const delivery = realDelivery ? new RealDeliveryStep({ plan: plan as never, params, roster: () => match.roster }) : noopDelivery;
  const deps: TickDeps = { admin: noopAdmin, match: new RealMatchStep(match), delivery, hazards: noopHazards, m3, hooks: realDelivery ? [delivery as never] : [] };
  const rng = new SeededRng(11);
  let seq = 0;
  const tick = (input: Partial<TickInput> = {}) => runTick(world, { ...emptyTickInput(), ...input }, rng, deps);
  const ride = (throttle: number, steer = 0) => tick({ controls: [{ player: 0, seq: ++seq, throttle, brake: 0, steer }] });
  if (human) tick({ joins: [{ playerKey: "a", playerNo: 0, team: 0, name: "Ayşe" }] });
  expect(matchControl(match, world).start(bots).ok).toBe(true);
  tick();
  tick();
  expect(world.phase).toBe("playing");
  return { world, match, m3, params, tick, ride, control: matchControl(match, world) };
}

describe("M3Adapter", () => {
  it("puts each player at the own store and the throttle of the phone moves the motorcycle", () => {
    const g = game(0);
    const store = plan.stores[0]!.pickup;
    const start = { ...g.world.poses[0]! };
    expect(Math.hypot(start.x - store.x, start.z - store.z)).toBeLessThan(1);
    for (let i = 0; i < 60; i++) g.ride(1);
    const now = g.world.poses[0]!;
    expect(now.speed).toBeGreaterThan(3);
    expect(Math.hypot(now.x - start.x, now.z - start.z)).toBeGreaterThan(5);
    expect(now.fallen).toBe(false);
    // Contracts coordinates: inside the city, heading in degrees.
    expect(now.x).toBeGreaterThan(0);
    expect(now.z).toBeGreaterThan(0);
    expect(now.heading).toBeGreaterThanOrEqual(0);
    expect(now.heading).toBeLessThan(360);
  });

  it("a motorcycle that gets its package stands, whatever the phone sends, and then rides off", () => {
    const g = game(0, true, true);
    // The package comes at the start, because the motorcycle stands in its depot.
    const start = { ...g.world.poses[0]! };
    expect(g.world.deliveries[0]).toMatchObject({ hasPackage: true });
    let held = 0;
    while (g.world.deliveries[0]!.loadTicks > 0) {
      g.ride(1, 1);
      held++;
      expect(Math.hypot(g.world.poses[0]!.x - start.x, g.world.poses[0]!.z - start.z)).toBeLessThan(0.01);
      expect(g.world.poses[0]!.heading).toBeCloseTo(start.heading, 5);
    }
    expect(held).toBeGreaterThan(25);
    for (let i = 0; i < 30; i++) g.ride(1);
    expect(g.world.poses[0]!.speed).toBeGreaterThan(3);
    // The numbers of the controls went on, so the phone knows what the server used.
    expect(g.world.controls[0]!.seq).toBe(held + 30);
  });

  it("the depot of another team is a wall: the rider falls at its open side, the own team rides in", () => {
    for (const own of [true, false]) {
      const g = game(0);
      const store = own ? 0 : 1; // the player is in team 0
      const { pickup } = plan.stores[store]!;
      const bike = [...g.m3.physicsState.bikes.values()][0]!;
      // On the outer road beside the depot, at 54 km/h straight at its open side.
      Object.assign(bike, { x: store === 0 ? 2 : 498, y: -pickup.z, heading: store === 0 ? 0 : Math.PI, speed: 15, slip: 0 });
      let fell = false;
      for (let i = 0; i < 30; i++) {
        g.ride(0.5);
        fell ||= g.world.poses[0]!.fallen;
      }
      const depth = store === 0 ? g.world.poses[0]!.x - 10 : 490 - g.world.poses[0]!.x;
      expect(fell).toBe(!own);
      if (own) expect(depth).toBeGreaterThan(3);
      else expect(depth).toBeLessThan(0);
    }
  });

  it("fills the city with NPC cars, follows the admin's car count and gives travel times", () => {
    const g = game(0);
    for (let i = 0; i < 150; i++) g.tick();
    expect(g.world.npcCars.length).toBeGreaterThan(5);
    for (const c of g.world.npcCars) {
      // The outer roads run on the edge of the 500 m city, so a lane can be a little outside.
      expect(c.x).toBeGreaterThan(-10);
      expect(c.z).toBeGreaterThan(-10);
      expect(c.x).toBeLessThan(510);
      expect(c.z).toBeLessThan(510);
      expect(c.size).toBeGreaterThan(2);
    }
    expect(g.world.travelTimes).toHaveLength(4);
    for (const row of g.world.travelTimes) {
      expect(row).toHaveLength(plan.delivery_candidates.length);
      expect(row.filter(Number.isFinite).length).toBeGreaterThan(plan.delivery_candidates.length / 2);
    }

    g.params.set("physics.npc_count", 0);
    for (let i = 0; i < 300 && g.world.npcCars.length > 0; i++) g.tick();
    expect(g.world.npcCars).toHaveLength(0);
  });

  it("drives the bots: they leave the store on their own", () => {
    const g = game(3, false, true); // with the real delivery: the bot gets its package and drives off
    const bots = g.match.roster.map((p) => p.playerNo);
    expect(bots).toHaveLength(3);
    const start = bots.map((no) => ({ ...g.world.poses[no]! }));
    for (let i = 0; i < 300; i++) g.tick();
    bots.forEach((no, i) => {
      const p = g.world.poses[no]!;
      expect(Math.hypot(p.x - start[i]!.x, p.z - start[i]!.z)).toBeGreaterThan(5);
      expect(g.world.controls[no]!.seq).toBeGreaterThan(0);
    });
  });

  it("drops a motorcycle M1 makes fall and stands it up again", () => {
    const g = game(0);
    // An earthquake of M1: the falls of the hazards part go to the physics.
    const deps = (g.m3 as unknown as { physics: M3Adapter["physics"] }).physics.bind(g.m3);
    const out = deps({ controls: g.world.controls, obstacles: [], quake: null, standUp: [], falls: [0] });
    expect(out.poses[0]!.fallen).toBe(true);
    const back = deps({ controls: g.world.controls, obstacles: [], quake: null, standUp: [0], falls: [] });
    expect(back.poses[0]!.fallen).toBe(false);
  });

  it("a bot rides for a lost player, and the phone is heard again when the player is back", () => {
    const g = game(0);
    for (let i = 0; i < 10; i++) g.ride(0);
    const phoneSeq = g.world.controls[0]!.seq;
    g.tick({ disconnects: [{ playerKey: "a" }] });
    for (let i = 0; i < 120; i++) g.tick();
    expect(g.match.roster[0]!.botControlled).toBe(true);
    expect(g.world.controls[0]!.seq).toBeGreaterThan(phoneSeq + 50); // the bot drives
    g.tick({ reconnects: [{ playerKey: "a" }] });
    expect(g.match.roster[0]!.botControlled).toBe(false);
    g.ride(0); // tick in which M3 hands the slot back
    for (let i = 0; i < 30; i++) g.ride(1);
    expect(g.world.controls[0]!.throttle).toBe(1);
  });

  it("starts a new game from the stores, with the cars and bots of the old one gone", () => {
    const g = game(1);
    for (let i = 0; i < 90; i++) g.ride(1);
    expect(g.m3.physicsState.bikes.size).toBe(2);
    g.control.reset();
    g.tick();
    expect(g.world.phase).toBe("lobby");
    expect(g.control.start(0).ok).toBe(true);
    g.tick();
    g.tick();
    expect(g.m3.physicsState.bikes.size).toBe(1);
    const store = plan.stores[0]!.pickup;
    expect(Math.hypot(g.world.poses[0]!.x - store.x, g.world.poses[0]!.z - store.z)).toBeLessThan(1);
  });

  it("stays well inside the 33 ms of a tick with 8 players and 40 cars", () => {
    const g = game(7);
    g.params.set("physics.npc_count", 40);
    for (let i = 0; i < 60; i++) g.ride(1);
    const t0 = performance.now();
    const n = 300;
    for (let i = 0; i < n; i++) g.ride(0.6, i % 90 < 45 ? 0.3 : -0.3);
    const ms = (performance.now() - t0) / n;
    expect(ms).toBeLessThan(10);
  });
});
