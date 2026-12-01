// M3 adapter (Muhib): NPC traffic of M3-4 alone, in the fake 6 × 6 city of M3
// (M3-physics-traffic/test/fakes/fakeRoadGraph.ts). No M1: this adapter gives what M1
// would give every tick (players, obstacles, admin parameter changes).
//
// The traffic runs faster than real time (time_scale sim seconds per real second), so a
// 30 s scenario shows two minutes of traffic. Graphs: number of cars and mean speed, the
// speed on the heavy traffic road, removed stuck cars.
//
// Params (scenario file, values in sim time where it says so):
//   physics.npc_count, physics.npc_speed_mps,
//   obstacles.heavy_traffic.effect      M1-5 names; also page sliders (`param:` inputs)
//   time_scale (4)                      sim seconds per real second
//   seed (2026)
//   heavy_road (33), road_work_road (7) the road of each obstacle (0–59)
// Inputs: the three M1-5 sliders, heavy_traffic and road_work (button, value on / off).
// A script value "$name" is the param `name` of this run, so a script step follows a value
// changed on the page (2-car-count-road-work.yaml: { input: physics.npc_count, value: "$count_high" }).
//
// The checks follow the values that are set, so a value changed on the page is checked too:
//   car count       = physics.npc_count, once it had time to change (no heavy traffic)
//   heavy traffic   = physics.npc_count + round(8 × effect)                (doc 7.3),
//                     never more, never below the count without it, and right in most samples
//                     (M3-4 adds an extra car only where the road has a free place: with effect 1
//                     and many cars the 50 m road is sometimes too full for the last one)
//   heavy road      slower than the other roads when effect ≥ 0.25
//   road work       no car drives onto the closed road
//   always          cars in the same lane never overlap; no car faster than 1.1 × the free speed
//                   (M3-4 gives every car 0.8–1.1 × the free speed, so the traffic is not uniform)
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Adapter, AdapterModule, Ctx } from "../../src/adapter.js";
import { REPO_DIR } from "../../src/modules.js";

const M3 = join(REPO_DIR, "M3-physics-traffic");
const NPC = join(M3, "src", "traffic", "npc", "index.ts");
const GRAPH = join(M3, "test", "fakes", "fakeRoadGraph.ts");

const DT = 1 / 30; // server tick
const SAMPLE_MS = 250; // real time between two samples
const SETTLE_S = 4; // sim seconds after a change before the counts are checked
const EXTRA_PER_EFFECT = 8; // doc 7.3: effect 1 adds 8 cars on the road
const MAX_SPEED_FACTOR = 1.1; // M3-4: every car drives at 0.8–1.1 × the free speed

// The parts of M3-4 this adapter uses (types written here, so the adapter loads on main
// before #65 is merged; the code itself is imported in start()).
interface Car { id: number; x: number; y: number; speed: number; edgeId: number | null; lane: number; length: number; state: string }
interface Out { cars: Car[]; metrics: { carCount: number; meanSpeed: number; stuckRemovals: number } }
interface Traffic { step(input: unknown): Out }
interface Graph { edges: { roadId: number }[]; roads: unknown[] }
type Obstacle = { id: number; type: "heavyTraffic" | "roadWork"; roadId: number };

const num = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);

function create(): Adapter {
  let ctx: Ctx;
  let traffic: Traffic | null = null;
  let graph: Graph;
  let changes: (c: Record<string, number>) => Record<string, number>;
  let timer: NodeJS.Timeout | null = null;
  let scale = 4;
  let simT = 0; // sim seconds
  let realT = 0; // ctx.now() at the last tick
  let out: Out | null = null;
  let params: Record<string, unknown> = {};

  // What is set now, and the changes for the next step.
  const set = { count: 20, speed: 11, effect: 0.5 };
  let pending: Record<string, number> = {};
  let heavyOn = false;
  let workOn = false;
  let heavyRoad = 33;
  let workRoad = 7;
  let countChangedAt = 0; // sim time of the last change of the car count or the heavy traffic
  let workAt = 0;

  // For the checks.
  const counts = { plain: 0, plainOk: 0, heavy: 0, heavyOk: 0 };
  let lastPlainBad = "";
  let lastHeavyBad = "";
  const heavySpeeds: number[] = []; // heavy road vs the others, during heavy traffic
  const otherSpeeds: number[] = [];
  let heavyEffectMin = 1;
  let heavyShort = 0; // samples with fewer extra cars than asked (no free place on the road)
  let heavyOut = 0; // samples with more cars than asked, or fewer than without heavy traffic
  let shortOnRoad = 0; // cars on the heavy road in the short samples (for the detail)
  let onWorkRoad = new Set<number>(); // cars that were on the road when it closed
  let enteredClosed = 0;
  let overlaps = 0;
  let worstOverlap = "";
  let tooFast = 0;
  let fastest = 0;
  let samples = 0;

  const obstacles = (): Obstacle[] => [
    ...(heavyOn ? [{ id: 1, type: "heavyTraffic" as const, roadId: heavyRoad }] : []),
    ...(workOn ? [{ id: 2, type: "roadWork" as const, roadId: workRoad }] : []),
  ];
  const road = (c: Car) => (c.edgeId === null ? -1 : graph.edges[c.edgeId].roadId);
  const expected = () => set.count + (heavyOn ? Math.round(EXTRA_PER_EFFECT * set.effect) : 0);

  const emitSet = () => {
    ctx.emit({ kind: "metric", name: "set_npc_count", value: expected(), unit: "cars" });
    ctx.emit({ kind: "metric", name: "set_free_speed_kmh", value: Math.round(set.speed * 36) / 10, unit: "km/h" });
  };

  const change = (name: string, value: number) => {
    pending[name] = value;
    if (name === "physics.npc_count") (set.count = Math.round(value)), (countChangedAt = simT);
    if (name === "physics.npc_speed_mps") set.speed = value;
    if (name === "obstacles.heavy_traffic.effect") {
      set.effect = value;
      if (heavyOn) countChangedAt = simT;
    }
    ctx.emit({ kind: "event", name: "admin_change", data: { name, value } });
    emitSet();
  };

  /** Checks the cars of one step (called for every sample). */
  const look = (o: Out) => {
    samples++;
    const settled = simT - countChangedAt >= SETTLE_S;
    if (settled) {
      const want = expected();
      const ok = o.metrics.carCount === want;
      if (heavyOn) {
        counts.heavy++;
        const n = o.metrics.carCount;
        if (ok) counts.heavyOk++;
        else if (n >= set.count && n < want) {
          heavyShort++;
          shortOnRoad += o.cars.filter((c) => road(c) === heavyRoad).length;
        } else {
          heavyOut++;
          lastHeavyBad = `${n} cars, expected ${set.count}–${want}`;
        }
      } else {
        counts.plain++;
        if (ok) counts.plainOk++;
        else lastPlainBad = `${o.metrics.carCount} cars, expected ${want}`;
      }
    }
    if (heavyOn && settled) {
      const on = o.cars.filter((c) => road(c) === heavyRoad && c.state === "driving");
      const off = o.cars.filter((c) => road(c) !== heavyRoad && c.state === "driving");
      if (on.length && off.length) {
        heavySpeeds.push(on.reduce((a, c) => a + c.speed, 0) / on.length);
        otherSpeeds.push(off.reduce((a, c) => a + c.speed, 0) / off.length);
        heavyEffectMin = Math.min(heavyEffectMin, set.effect);
      }
    }
    if (workOn) {
      for (const c of o.cars) if (road(c) === workRoad && !onWorkRoad.has(c.id) && simT - workAt > 0.5) enteredClosed++;
    }
    // Cars on the same edge and lane must not overlap (their centres are at least half of
    // both lengths apart).
    const byLane = new Map<string, Car[]>();
    for (const c of o.cars) {
      if (c.edgeId === null || c.state === "offroad") continue;
      const k = `${c.edgeId}/${c.lane}`;
      byLane.set(k, [...(byLane.get(k) ?? []), c]);
    }
    for (const cs of byLane.values()) {
      for (let i = 0; i < cs.length; i++)
        for (let j = i + 1; j < cs.length; j++) {
          const d = Math.hypot(cs[i].x - cs[j].x, cs[i].y - cs[j].y);
          const need = (cs[i].length + cs[j].length) / 2;
          if (d < need - 0.05) {
            overlaps++;
            worstOverlap = `cars ${cs[i].id} and ${cs[j].id}: ${d.toFixed(2)} m apart, ${need.toFixed(2)} m needed`;
          }
        }
    }
    for (const c of o.cars) {
      fastest = Math.max(fastest, c.speed);
      if (c.speed > set.speed * MAX_SPEED_FACTOR + 0.01) tooFast++;
    }
  };

  const sample = () => {
    if (!out) return;
    const m = out.metrics;
    ctx.emit({ kind: "metric", name: "npc_count", value: m.carCount, unit: "cars" });
    emitSet();
    ctx.emit({ kind: "metric", name: "mean_speed_kmh", value: Math.round(m.meanSpeed * 36) / 10, unit: "km/h" });
    if (heavyOn) {
      const on = out.cars.filter((c) => road(c) === heavyRoad);
      if (on.length) ctx.emit({ kind: "metric", name: "heavy_road_speed_kmh", value: Math.round((on.reduce((a, c) => a + c.speed, 0) / on.length) * 36) / 10, unit: "km/h" });
    }
    ctx.emit({ kind: "metric", name: "stuck_removals", value: m.stuckRemovals, unit: "total" });
    ctx.emit({ kind: "metric", name: "sim_time_s", value: Math.round(simT * 10) / 10, unit: "s" });
  };

  const tick = () => {
    if (!traffic) return;
    const now = ctx.now();
    let left = (now - realT) * scale;
    realT = now;
    while (left > 1e-9) {
      const params = Object.keys(pending).length ? changes(pending) : undefined;
      pending = {};
      out = traffic.step({ dt: DT, players: PLAYERS, obstacles: obstacles(), carHits: [], params });
      simT += DT;
      left -= DT;
    }
    if (out) look(out);
    sample();
  };

  return {
    async start(s, c) {
      ctx = c;
      params = s.params;
      const npc = (await import(pathToFileURL(NPC).href)) as {
        NpcTraffic: new (g: unknown, o: unknown) => Traffic;
        trafficParamChanges: (c: Record<string, number>) => Record<string, number>;
      };
      const fake = (await import(pathToFileURL(GRAPH).href)) as { makeGridGraph: () => Graph };
      graph = fake.makeGridGraph();
      changes = npc.trafficParamChanges;
      scale = Math.max(0.5, Math.min(20, num(s.params.time_scale, 4)));
      heavyRoad = Math.round(num(s.params.heavy_road, 33));
      if (!graph.roads[heavyRoad]) throw new Error(`heavy_road ${heavyRoad}: the fake city has roads 0–${graph.roads.length - 1}`);
      workRoad = Math.round(num(s.params.road_work_road, 7));
      set.count = Math.round(num(s.params["physics.npc_count"], 20));
      set.speed = num(s.params["physics.npc_speed_mps"], 11);
      set.effect = num(s.params["obstacles.heavy_traffic.effect"], 0.5);
      const start = changes({ "physics.npc_count": set.count, "physics.npc_speed_mps": set.speed, "obstacles.heavy_traffic.effect": set.effect });
      traffic = new npc.NpcTraffic(graph, { seed: Math.round(num(s.params.seed, 2026)), params: start });
      ctx.emit({ kind: "log", text: `M3-4 NPC traffic in the fake city: ${graph.roads.length} roads, ${set.count} cars, ${scale}× real time` });
      realT = ctx.now();
      emitSet();
      timer = setInterval(tick, SAMPLE_MS);
    },

    input(name, raw) {
      if (!traffic) return;
      const value = typeof raw === "string" && raw.startsWith("$") ? params[raw.slice(1)] : raw;
      if (name === "physics.npc_count" || name === "physics.npc_speed_mps" || name === "obstacles.heavy_traffic.effect") {
        change(name, Number(value));
      } else if (name === "heavy_traffic" || name === "road_work") {
        const on = value === undefined ? !(name === "heavy_traffic" ? heavyOn : workOn) : value === true || value === "on";
        if (name === "heavy_traffic") {
          if (on === heavyOn) return;
          heavyOn = on;
          countChangedAt = simT;
          ctx.emit({ kind: "event", name: on ? "heavy_traffic_on" : "heavy_traffic_off", data: { road: heavyRoad, effect: set.effect, extra: Math.round(EXTRA_PER_EFFECT * set.effect) } });
        } else {
          if (on === workOn) return;
          workOn = on;
          workAt = simT;
          onWorkRoad = new Set((out?.cars ?? []).filter((c) => road(c) === workRoad).map((c) => c.id));
          ctx.emit({ kind: "event", name: on ? "road_work_on" : "road_work_off", data: { road: workRoad } });
        }
        emitSet();
      }
    },

    stop() {
      if (timer) clearInterval(timer);
      if (!traffic) return;
      ctx.emit({ kind: "log", text: `${simT.toFixed(0)} s of traffic in ${ctx.now().toFixed(0)} s, ${samples} samples` });
      ctx.emit({ kind: "check", name: "traffic runs", ok: samples > 0, detail: `${simT.toFixed(0)} s of traffic` });
      if (counts.plain) {
        ctx.emit({ kind: "check", name: "car count follows the set count", ok: counts.plainOk >= counts.plain * 0.95, detail: `${counts.plainOk} of ${counts.plain} samples right${lastPlainBad ? `, last wrong: ${lastPlainBad}` : ""}` });
      }
      if (counts.heavy) {
        ctx.emit({ kind: "check", name: "heavy traffic adds 8 × effect cars", ok: heavyOut === 0 && counts.heavyOk >= counts.heavy * 0.7, detail: `${counts.heavyOk} of ${counts.heavy} samples right (effect ${set.effect} → +${Math.round(EXTRA_PER_EFFECT * set.effect)})${heavyShort ? `, ${heavyShort} short while road ${heavyRoad} had no free place (${(shortOnRoad / heavyShort).toFixed(0)} cars on it)` : ""}${heavyOut ? `, ${heavyOut} out of range, last: ${lastHeavyBad}` : ""}` });
      }
      if (counts.heavy && set.effect < 0.25) {
        ctx.emit({ kind: "check", name: "heavy traffic road is slower", ok: true, detail: `not measured: effect ${set.effect} adds ${Math.round(EXTRA_PER_EFFECT * set.effect)} cars, too few to slow the road` });
      } else if (heavySpeeds.length && heavyEffectMin >= 0.25) {
        const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
        const h = avg(heavySpeeds) * 3.6;
        const o = avg(otherSpeeds) * 3.6;
        ctx.emit({ kind: "check", name: "heavy traffic road is slower", ok: h < o * 0.85, detail: `${h.toFixed(1)} km/h on road ${heavyRoad}, ${o.toFixed(1)} km/h on the others` });
      }
      if (workAt > 0 || workOn) ctx.emit({ kind: "check", name: "no car drives onto the closed road", ok: enteredClosed === 0, detail: `${enteredClosed} times a new car was on road ${workRoad}` });
      ctx.emit({ kind: "check", name: "cars in a lane never overlap", ok: overlaps === 0, detail: overlaps ? `${overlaps} times, last: ${worstOverlap}` : `${samples} samples` });
      ctx.emit({ kind: "check", name: "no car faster than 1.1 × the free speed", ok: tooFast === 0, detail: `fastest ${(fastest * 3.6).toFixed(1)} km/h, limit ${(set.speed * MAX_SPEED_FACTOR * 3.6).toFixed(1)} km/h (free speed ${(set.speed * 3.6).toFixed(1)})` });
      traffic = null;
    },
  };
}

// Two players standing at their stores, next to the road (as in the M3-4 demo).
const PLAYERS = [
  { id: 0, x: 15, y: 15, heading: 0, speed: 0, fallen: false },
  { id: 1, x: 235, y: 235, heading: 0, speed: 0, fallen: false },
];

export function ready(): string | null {
  if (!existsSync(NPC)) return "M3-4 NPC traffic is in PR #65; it runs here when #65 is on main";
  return null;
}

export default { create, ready } satisfies AdapterModule;
export { create };
