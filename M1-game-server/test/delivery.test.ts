import { describe, expect, it } from "vitest";
import {
  candidatePositions,
  Deliveries,
  FIND_ME_COOLDOWN_S,
  outsideCity,
  PICKUP_S,
  type DeliveryEvent,
  type PlayerView,
} from "../src/delivery/index.js";
import { FakeParams, FakeRng, fakeTravel, PLAN } from "./delivery-fakes.js";

const TPS = 30;
const POSITIONS = candidatePositions(PLAN);

function setup(seed = 1) {
  const params = new FakeParams();
  const d = new Deliveries({ plan: PLAN, params, rng: new FakeRng(seed), ticksPerSecond: TPS });
  return { params, d };
}

/** A player standing at a place. */
function at(id: number, x: number, z: number, speed = 0, fallen = false): PlayerView {
  return { id, team: Math.floor(id / 2), x, z, speed, fallen };
}

const atStore = (id: number): PlayerView => {
  const s = PLAN.stores[Math.floor(id / 2)].pickup;
  return at(id, s.x, s.z);
};

const sortedTimes = (team: number): number[] =>
  Object.values(fakeTravel(POSITIONS)(team).times_s).filter((t): t is number => t !== null).sort((a, b) => a - b);

describe("delivery points", () => {
  it("lie at the edge of their road", () => {
    expect(POSITIONS.size).toBe(60);
    // Candidate 0: middle of segment h_0_0 (x 0 to 100, z 0), north side, 2 lanes of 3.5 m.
    expect(POSITIONS.get(0)).toEqual({ x: 50, z: -7 });
  });
});

describe("package pickup", () => {
  it("gives a package automatically inside the own store area", () => {
    const { d } = setup();
    d.addPlayer(0, 0);
    const events = d.update(0, [atStore(0)], fakeTravel(POSITIONS));
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("picked_up");
    const s = d.player(0, 0);
    expect(s.hasPackage).toBe(true);
    expect(s.compassTarget).toEqual(POSITIONS.get(s.candidate!));
  });

  it("gives the package only after a stop, and the motorcycle stands while it comes into the box", () => {
    const { d } = setup();
    d.addPlayer(0, 0);
    const rolling = { ...atStore(0), speed: 6 };
    expect(d.update(0, [rolling], fakeTravel(POSITIONS))).toEqual([]);
    expect(d.player(0, 0)).toMatchObject({ hasPackage: false, loadTicks: 0, packageWait_s: null });
    expect(d.update(1, [{ ...rolling, speed: 0.2 }], fakeTravel(POSITIONS))).toHaveLength(1);
    const ticks = Math.round(PICKUP_S * TPS);
    expect(d.player(0, 1)).toMatchObject({ hasPackage: true, loadTicks: ticks });
    expect(d.player(0, 1 + ticks - 1).loadTicks).toBe(1);
    expect(d.player(0, 1 + ticks).loadTicks).toBe(0);
  });

  it("never sends anybody to the strip outside the city", () => {
    const outside = [...POSITIONS].filter(([, p]) => outsideCity(PLAN, p)).map(([id]) => id);
    expect(outside).toHaveLength(16);
    const chosen = new Set<number>();
    for (let seed = 1; seed <= 25; seed++) {
      const { d } = setup(seed);
      for (let id = 0; id < 8; id++) d.addPlayer(id, Math.floor(id / 2));
      for (let round = 0; round < 12; round++) {
        d.update(round, Array.from({ length: 8 }, (_, id) => atStore(id)), fakeTravel(POSITIONS));
        for (let id = 0; id < 8; id++) chosen.add(d.player(id, round).candidate ?? -1);
        d.reset();
      }
    }
    chosen.delete(-1);
    expect([...chosen].filter((id) => outside.includes(id))).toEqual([]);
    expect(chosen.size).toBe(44); // and every point inside is still used
  });

  it("gives nothing outside the store area or to a fallen player", () => {
    const { d } = setup();
    d.addPlayer(0, 0);
    d.addPlayer(1, 0);
    const store = PLAN.stores[0].pickup;
    const events = d.update(0, [at(0, store.x + 11, store.z), { ...atStore(1), fallen: true }], fakeTravel(POSITIONS));
    expect(events).toEqual([]);
    expect(d.player(0, 0).compassTarget).toEqual({ x: store.x, z: store.z });
  });

  it("chooses a near point with far chance 0 and a far point with far chance 1", () => {
    for (const [chance, near] of [[0, true], [1, false]] as const) {
      const { d, params } = setup();
      params.set("players.0.far_chance", chance);
      const times = sortedTimes(0);
      const median = times[Math.ceil(times.length / 2) - 1];
      d.addPlayer(0, 0);
      for (let round = 0; round < 40; round++) {
        d.update(round, [atStore(0)], fakeTravel(POSITIONS));
        const t = d.player(0, round).expectedTime_s;
        expect(near ? t <= median : t > median).toBe(true);
        d.reset();
      }
    }
  });

  it("never gives the same point to two players at the same time", () => {
    const { d } = setup(5);
    for (let p = 0; p < 8; p++) d.addPlayer(p, Math.floor(p / 2));
    for (let round = 0; round < 50; round++) {
      d.update(round, Array.from({ length: 8 }, (_, p) => atStore(p)), fakeTravel(POSITIONS));
      const chosen = Array.from({ length: 8 }, (_, p) => d.player(p, round).candidate);
      expect(chosen.every((c) => c !== null)).toBe(true);
      expect(new Set(chosen).size).toBe(8);
      d.reset();
    }
  });

  it("skips points that cannot be reached", () => {
    const { d } = setup();
    const open = 17;
    const closed = new Set([...POSITIONS.keys()].filter((id) => id !== open));
    d.addPlayer(0, 0);
    d.update(0, [atStore(0)], fakeTravel(POSITIONS, closed));
    expect(d.player(0, 0).candidate).toBe(open);
  });

  it("waits at the store while no point is free, and gets one later", () => {
    const { d } = setup();
    const all = new Set(POSITIONS.keys());
    d.addPlayer(0, 0);
    expect(d.update(0, [atStore(0)], fakeTravel(POSITIONS, all))).toEqual([]);
    expect(d.player(0, 0).hasPackage).toBe(false);
    d.update(1, [atStore(0)], fakeTravel(POSITIONS));
    expect(d.player(0, 1).hasPackage).toBe(true);
  });
});

describe("points and delivery", () => {
  function picked() {
    const { d, params } = setup();
    d.addPlayer(0, 0);
    d.update(0, [atStore(0)], fakeTravel(POSITIONS));
    const s = d.player(0, 0);
    return { d, params, s, point: POSITIONS.get(s.candidate!)! };
  }

  it("fixes base + bonus × expected time when the point is chosen", () => {
    const { s } = picked();
    expect(s.points).toBe(Math.round(100 + 2 * s.expectedTime_s));
  });

  it("delivers automatically when the player stops in the area", () => {
    const { d, s, point } = picked();
    const events = d.update(90, [at(0, point.x + 1, point.z, 0.2)], fakeTravel(POSITIONS));
    expect(events).toEqual<DeliveryEvent[]>([
      { type: "delivered", player: 0, team: 0, candidate: s.candidate!, points: s.points, time_s: 3 },
    ]);
    expect(d.scores()).toEqual([s.points, 0, 0, 0]);
    const after = d.player(0, 90);
    expect(after.hasPackage).toBe(false);
    expect(after.compassTarget).toEqual({ x: PLAN.stores[0].pickup.x, z: PLAN.stores[0].pickup.z });
  });

  it("does not deliver while moving, outside the area or after a fall", () => {
    const { d, point } = picked();
    const travel = fakeTravel(POSITIONS);
    expect(d.update(1, [at(0, point.x, point.z, 3)], travel)).toEqual([]);
    expect(d.update(2, [at(0, point.x + 5, point.z, 0)], travel)).toEqual([]);
    expect(d.update(3, [at(0, point.x, point.z, 0, true)], travel)).toEqual([]);
    expect(d.player(0, 3).hasPackage).toBe(true);
  });

  it("reset forgets the package, its points and its expected time", () => {
    const { d } = picked();
    d.reset();
    const after = d.player(0, 0);
    expect([after.hasPackage, after.points, after.expectedTime_s, after.candidate]).toEqual([false, 0, 0, null]);
    expect(d.scores()).toEqual([0, 0, 0, 0]);
  });

  it("does not deliver while reversing, but does once the reverse speed is small", () => {
    const { d, point } = picked();
    const travel = fakeTravel(POSITIONS);
    expect(d.update(1, [at(0, point.x, point.z, -2.5)], travel)).toEqual([]);
    expect(d.player(0, 1).hasPackage).toBe(true);
    expect(d.update(2, [at(0, point.x, point.z, -0.2)], travel)[0]?.type).toBe("delivered");
  });

  it("uses the admin's delivery area size", () => {
    const { d, params, point } = picked();
    params.set("game.delivery_radius_m", 6);
    const events = d.update(1, [at(0, point.x + 5, point.z, 0)], fakeTravel(POSITIONS));
    expect(events[0]?.type).toBe("delivered");
  });

  it("keeps the given points when an obstacle changes the travel times later", () => {
    const { d, s, point } = picked();
    const slower = (team: number) => {
      const t = fakeTravel(POSITIONS)(team);
      for (const k of Object.keys(t.times_s)) t.times_s[k] = (t.times_s[k] ?? 0) * 3;
      return t;
    };
    const events = d.update(5, [at(0, point.x, point.z, 0)], slower);
    expect(events[0]).toMatchObject({ type: "delivered", points: s.points });
  });
});

describe("Find me", () => {
  it("flashes for 1 s, then waits 5 s, and two presses in one tick count once", () => {
    const { d } = setup();
    d.addPlayer(0, 0);
    expect(d.findMe(10, 0)).toBe(true);
    expect(d.findMe(10, 0)).toBe(false);
    expect(d.player(0, 10)).toMatchObject({ findMeActive: true, findMeWait_s: FIND_ME_COOLDOWN_S });
    expect(d.player(0, 10 + TPS).findMeActive).toBe(false);
    expect(d.findMe(10 + 2 * TPS, 0)).toBe(false);
    expect(d.player(0, 10 + 2 * TPS).findMeWait_s).toBeCloseTo(3, 9);
    expect(d.findMe(10 + 5 * TPS, 0)).toBe(true);
  });
});

describe("the whole delivery cycle", () => {
  /** Players ride to their point and back; returns all events. */
  function play(seed: number, rounds: number) {
    const { d, params } = setup(seed);
    // Players are moved every tick here, so the queue must never be empty: a package every tick.
    params.set("game.queue_every_s", 1 / TPS);
    for (let p = 0; p < 8; p++) d.addPlayer(p, Math.floor(p / 2));
    const events: DeliveryEvent[] = [];
    const travel = fakeTravel(POSITIONS);
    for (let tick = 0; tick < rounds * 2; tick++) {
      // Even ticks: everybody at the store. Odd ticks: everybody at the own point.
      const players = Array.from({ length: 8 }, (_, p) => {
        const c = d.player(p, tick).candidate;
        if (tick % 2 === 0 || c === null) return atStore(p);
        const pt = POSITIONS.get(c)!;
        return at(p, pt.x, pt.z);
      });
      events.push(...d.update(tick, players, travel));
      for (let p = 0; p < 8; p++) {
        const s = d.player(p, tick);
        // Every player always has a package or a place to go.
        expect(Number.isFinite(s.compassTarget.x) && Number.isFinite(s.compassTarget.z)).toBe(true);
      }
    }
    return { d, events };
  }

  it("is fair for the four teams in a city that is the same on all sides", () => {
    const { events } = play(3, 300);
    const delivered = events.filter((e) => e.type === "delivered");
    expect(delivered.length).toBeGreaterThan(8 * 250);
    const mean = [0, 1, 2, 3].map((team) => {
      const pts = delivered.filter((e) => e.team === team).map((e) => e.points);
      return pts.reduce((a, b) => a + b, 0) / pts.length;
    });
    const avg = mean.reduce((a, b) => a + b, 0) / 4;
    for (const m of mean) expect(Math.abs(m - avg) / avg).toBeLessThan(0.05);
  });

  it("gives exactly the same game for the same seed", () => {
    const a = play(9, 100);
    const b = play(9, 100);
    expect(a.events).toEqual(b.events);
    expect(a.d.scores()).toEqual(b.d.scores());
  });
});

describe("package queue of each team", () => {
  const S = (seconds: number) => Math.round(seconds * TPS);

  it("starts with 3 of 5 places full and a new package every 60 s", () => {
    const { d } = setup();
    d.update(0, [], fakeTravel(POSITIONS));
    expect(d.teamQueues(0)[0]).toMatchObject({ waiting: 3, size: 5, nextIn_s: 60, delivered: 0, missed: 0, total: 8 });
    d.update(S(60), [], fakeTravel(POSITIONS));
    expect(d.teamQueues(S(60)).map((q) => q.waiting)).toEqual([4, 4, 4, 4]);
  });

  it("a player takes the first package; with an empty queue the player waits for the next one", () => {
    const { d, params } = setup();
    params.set("game.queue_start", 1);
    d.addPlayer(0, 0);
    d.addPlayer(1, 0);
    const travel = fakeTravel(POSITIONS);
    d.update(0, [atStore(0), atStore(1)], travel);
    expect(d.player(0, 0).hasPackage).toBe(true);
    expect(d.player(1, 0).hasPackage).toBe(false);
    expect(d.teamQueues(0)[0]!.waiting).toBe(0);
    // Only the player who waits at the store gets the seconds.
    expect(d.player(0, 0).packageWait_s).toBeNull();
    expect(d.player(1, 0).packageWait_s).toBe(60);
    d.update(S(59), [atStore(0), atStore(1)], travel);
    expect(d.player(1, S(59))).toMatchObject({ hasPackage: false, packageWait_s: 1 });
    d.update(S(59) + 1, [atStore(0), at(1, 250, 250)], travel);
    expect(d.player(1, S(59) + 1).packageWait_s).toBeNull();
    d.update(S(60), [atStore(0), atStore(1)], travel);
    expect(d.player(1, S(60))).toMatchObject({ hasPackage: true, packageWait_s: null });
    // The other teams have their own queues.
    expect(d.teamQueues(S(60))[1]!.waiting).toBe(2);
  });

  it("says that no package comes any more when the next one is after the end", () => {
    const { d, params } = setup();
    params.set("game.queue_start", 0);
    d.addPlayer(0, 0);
    d.update(0, [], fakeTravel(POSITIONS));
    d.update(S(299), [], fakeTravel(POSITIONS));
    params.set("game.queue_size", 1);
    d.addPlayer(1, 0);
    d.update(S(299), [atStore(0), atStore(1)], fakeTravel(POSITIONS));
    expect(d.player(0, S(299)).hasPackage).toBe(true);
    expect(d.player(1, S(299)).packageWait_s).toBe(0);
  });

  it("a new time between packages counts from the last package at once", () => {
    const { d, params } = setup();
    d.update(0, [], fakeTravel(POSITIONS));
    params.set("game.queue_every_s", 20);
    d.update(S(10), [], fakeTravel(POSITIONS));
    expect(d.teamQueues(S(10))[0]).toMatchObject({ waiting: 3, nextIn_s: 10 });
    // Shorter than the time that is already over: one package now, not several.
    params.set("game.queue_every_s", 5);
    d.update(S(11), [], fakeTravel(POSITIONS));
    expect(d.teamQueues(S(11))[0]).toMatchObject({ waiting: 4, nextIn_s: 5 });
    params.set("game.queue_every_s", 90);
    d.update(S(12), [], fakeTravel(POSITIONS));
    expect(d.teamQueues(S(12))[0]).toMatchObject({ waiting: 4, nextIn_s: 89 });
  });

  it("loses the package that comes to a full queue", () => {
    const { d, params } = setup();
    params.set("game.queue_every_s", 30);
    d.update(0, [], fakeTravel(POSITIONS));
    d.update(S(120), [], fakeTravel(POSITIONS));
    expect(d.teamQueues(S(120))[2]).toMatchObject({ waiting: 5, missed: 2, total: 13 });
  });

  it("counts deliveries, follows the admin's size and starts again after reset", () => {
    const { d, params } = setup();
    d.addPlayer(0, 0);
    const travel = fakeTravel(POSITIONS);
    d.update(0, [atStore(0)], travel);
    const pt = POSITIONS.get(d.player(0, 0).candidate!)!;
    d.update(1, [at(0, pt.x, pt.z)], travel);
    expect(d.teamQueues(1)[0]!.delivered).toBe(1);
    params.set("game.queue_size", 1);
    d.update(2, [], travel);
    expect(d.teamQueues(2)[0]).toMatchObject({ waiting: 1, size: 1 });
    d.reset();
    params.set("game.queue_size", 5);
    d.update(0, [], travel);
    expect(d.teamQueues(0)[0]).toMatchObject({ waiting: 3, delivered: 0, missed: 0 });
  });
});
