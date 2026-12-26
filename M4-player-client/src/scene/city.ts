import * as THREE from "three";
import { roadWidth, teamColor } from "./pose.ts";
import { buildKitchen } from "./depot-kitchen.ts";
import { Props } from "./props.ts";
import { cityMaterial, texture } from "./textures.ts";
import { buildFence, buildMeadow, outside } from "./meadow.ts";
import { buildDepotGates } from "./depot-gates.ts";
import { buildTeamSigns, SIGN_M, SIGN_Y, signPlace } from "./team-signs.ts";
import { buildTown, CHUNK_M, modelPart, Town, type V } from "./town.ts";
import type { CityPlan } from "./types.ts";

export const CITY_COLORS = {
  asphalt: "#3a3f47",
  sidewalk: "#c9c4b8",
  lawn: "#8fbf62",
  yellow: "#f2c94c",
  white: "#f4f4f0",
  window: "#2c3a4a",
  windowLit: "#ffe2a0",
};

const CROSSWALK_M = 3;
const DASH_M = 3;
const GAP_M = 5;

export interface CityParts {
  group: THREE.Group;
  /** The city, the fence and the meadow, cut into parts of one block. */
  parts: THREE.Mesh[];
  /** The small things of each block (lamps, lights, benches, bushes): drawn only near the player, see `showDetail`. */
  details: THREE.Mesh[];
  town: Town;
  small: Town;
  /** The lines and the crosswalks on the roads. */
  markings: Stripe[];
  stores: THREE.Group[];
  props: Props;
  triangles: number;
  /** The stripes in the open sides of the depots, one mesh for each team. */
  gates: THREE.Group;
}

export function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 13, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function material(color: string): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color });
}

export type Stripe = { x: number; z: number; sx: number; sz: number; yaw: number };

/** Paint on the road: flat faces just above the asphalt, in the parts of the city. */
function paintRoad(town: Town, list: readonly Stripe[], color: string): void {
  const c = town.color(color);
  for (const b of list) {
    const [ux, uz] = [Math.cos(b.yaw) * b.sx * 0.5, -Math.sin(b.yaw) * b.sx * 0.5];
    const [vx, vz] = [Math.sin(b.yaw) * b.sz * 0.5, Math.cos(b.yaw) * b.sz * 0.5];
    const at = (u: number, v: number): V => [b.x + ux * u + vx * v, 0.025, b.z + uz * u + vz * v];
    town.face([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], [0, 1, 0], c);
  }
}

function gridLines(plan: CityPlan): { xs: number[]; zs: number[] } {
  const uniq = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);
  return { xs: uniq(plan.nodes.map((n) => n.x)), zs: uniq(plan.nodes.map((n) => n.z)) };
}

function segmentsOf(plan: CityPlan) {
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  return plan.segments.map((s) => {
    const a = byId.get(s.a)!;
    const b = byId.get(s.b)!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    return { a, len, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len };
  });
}

function buildGround(plan: CityPlan, group: THREE.Group, half: number): void {
  const size = plan.world.size_m;
  const road = size + 2 * half;
  const roadMap = texture("asphalt")?.clone() ?? null;
  if (roadMap) roadMap.repeat.set(road / 5, road / 5);
  const asphalt = new THREE.Mesh(
    new THREE.PlaneGeometry(road, road).rotateX(-Math.PI / 2),
    roadMap ? new THREE.MeshLambertMaterial({ map: roadMap, color: new THREE.Color(1.22, 1.22, 1.22) }) : material(CITY_COLORS.asphalt),
  );
  asphalt.position.set(size / 2, 0, size / 2);
  asphalt.receiveShadow = true;
  asphalt.name = "asphalt";
  group.add(asphalt);
}

function buildMarkings(plan: CityPlan, town: Town, half: number): Stripe[] {
  const lane = plan.grid.lane_width_m;
  const yellow: Stripe[] = [];
  const white: Stripe[] = [];
  for (const s of segmentsOf(plan)) {
    const yaw = Math.atan2(-s.uz, s.ux);
    const at = (along: number, side: number) => ({
      x: s.a.x + s.ux * along - s.uz * side,
      z: s.a.z + s.uz * along + s.ux * side,
    });
    const from = half + CROSSWALK_M + 1;
    const to = s.len - from;
    for (const side of [-0.18, 0.18]) {
      const p = at((from + to) / 2, side);
      yellow.push({ ...p, sx: to - from, sz: 0.14, yaw });
    }
    for (const side of [-lane, lane]) {
      for (let d = from; d + DASH_M <= to; d += DASH_M + GAP_M) {
        const p = at(d + DASH_M / 2, side);
        white.push({ ...p, sx: DASH_M, sz: 0.14, yaw });
      }
    }
    for (const end of [half, s.len - half - CROSSWALK_M]) {
      for (let o = -half + 0.9; o < half - 0.6; o += 1.1) {
        const p = at(end + CROSSWALK_M / 2, o);
        white.push({ ...p, sx: CROSSWALK_M, sz: 0.55, yaw });
      }
    }
  }
  paintRoad(town, yellow, CITY_COLORS.yellow);
  paintRoad(town, white, CITY_COLORS.white);
  return [...yellow, ...white];
}

function buildStore(store: CityPlan["stores"][number], size: number, town: Town): THREE.Group {
  const g = new THREE.Group();
  g.name = `store-${store.team}`;
  g.position.set(store.pickup.x, 0, store.pickup.z);
  const color = teamColor(store.team);
  const r = store.pickup.radius_m;
  const pad = new THREE.Mesh(
    new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.28 }),
  );
  pad.position.y = 0.22;
  const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.5, r, 48).rotateX(-Math.PI / 2), material(color));
  ring.position.y = 0.23;
  ring.name = "ring";
  g.add(pad, ring);

  // The board of the sign in the team colour; the logo on it is in team-signs.ts.
  const sign = [
    modelPart(new THREE.CylinderGeometry(0.22, 0.28, 3, 8, 1, true).translate(0, 1.5, 0), "#e8e8e8"),
    modelPart(new THREE.BoxGeometry(SIGN_M, SIGN_M, 0.4).translate(0, SIGN_Y, 0), color),
  ];
  town.add(sign, signPlace(store, size));
  return g;
}

export const SIDEWALK_TOP = 0.18;
export const LAWN_TOP = 0.2;
const LAWN_INSET = 3;

export function groundHeight(plan: CityPlan): (x: number, z: number) => number {
  const { xs, zs } = gridLines(plan);
  const half = roadWidth(plan.grid) / 2;
  const cell = (v: number, lines: number[]) => {
    for (let i = 0; i + 1 < lines.length; i++) {
      const lo = lines[i] + half;
      const hi = lines[i + 1] - half;
      if (v > lo && v < hi) return Math.min(v - lo, hi - v);
    }
    return -1;
  };
  return (x, z) => {
    if (outside(plan.world.size_m, x, z) > half) return SIDEWALK_TOP; // the sidewalk in front of the fence
    const dx = cell(x, xs);
    const dz = cell(z, zs);
    if (dx < 0 || dz < 0) return 0;
    return Math.min(dx, dz) > LAWN_INSET ? LAWN_TOP : SIDEWALK_TOP;
  };
}

export function buildCity(plan: CityPlan): CityParts {
  const group = new THREE.Group();
  group.name = "city";
  const half = roadWidth(plan.grid) / 2;
  buildGround(plan, group, half);
  const town = buildTown(plan);
  const markings = buildMarkings(plan, town, half);
  const small = new Town(plan.world.size_m);
  buildMeadow(town, small, plan);
  for (const s of plan.stores) buildKitchen(small, s, plan.world.size_m);
  const props = new Props(plan, town, small);
  const stores = plan.stores.map((st) => buildStore(st, plan.world.size_m, town));
  // Everything that stands still is in the two towns now: cut them.
  const material = cityMaterial();
  const parts = town.meshes("city", material);
  const details = small.meshes("detail", material);
  const gates = buildDepotGates(plan);
  group.add(...parts, ...details, buildFence(plan.world.size_m), props.group, ...stores, buildTeamSigns(plan), gates);
  return { group, parts, details, town, small, markings, stores, props, gates, triangles: town.triangles + small.triangles };
}

/** Shows the small things only in the blocks that are within `range` metres of the player. */
export function showDetail(details: readonly THREE.Mesh[], x: number, z: number, range: number): void {
  for (const m of details) {
    const dx = Math.max(0, Math.abs(m.userData.x - x) - CHUNK_M / 2);
    const dz = Math.max(0, Math.abs(m.userData.z - z) - CHUNK_M / 2);
    m.visible = dx * dx + dz * dz < range * range;
  }
}
