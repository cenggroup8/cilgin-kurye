import * as THREE from "three";
import { PUDDLE_LANE_WIDTH_M, PUDDLE_LENGTH_M } from "../physics-model/physics/collide/constants.ts";
import { isJunction } from "../physics-model/traffic/npc/contract.ts";
import { hash } from "./city.ts";
import { sendInstances, withColors } from "./pool.ts";
import { roadWidth } from "./pose.ts";
import { puddleTexture } from "./textures.ts";
import type { CityPlan, SceneObstacle } from "./types.ts";

export const BARRIER_SPAN_M = 20;
export { PUDDLE_LANE_WIDTH_M, PUDDLE_LENGTH_M };
/** An obstacle that appears while the player watches grows in during this time, seconds. */
export const APPEAR_S = 0.9;

/** 0 → 1 with a small overshoot (ease out back): the barrier pops up and settles. */
export function appearScale(age: number): number {
  const t = Math.min(1, Math.max(0, age / APPEAR_S));
  const c = 1.9;
  return Math.max(0.001, 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2));
}
// Room for the longest list M1 makes (120 obstacles, `MAX_OBSTACLES`), whatever is in it: an obstacle that is
// not drawn for want of room still stops the motorcycle.
const CAPACITY = { cone: 8400, band: 8400, board: 12500, leg: 2500, body: 1800, cabin: 1800, puddle: 200, sign: 400 };
/** The same spacing as the crashed cars of M3 (`ACCIDENT_CAR_SPACING_M`). */
const CAR_SPACING_M = 6;

export interface Placement {
  x: number;
  z: number;
  ux: number;
  uz: number;
  yaw: number;
  side: number;
  width: number;
}

export function placeObstacle(plan: CityPlan, o: SceneObstacle): Placement | null {
  const seg = plan.segments.find((s) => s.id === o.segment);
  if (!seg) return null;
  const a = plan.nodes.find((n) => n.id === seg.a);
  const b = plan.nodes.find((n) => n.id === seg.b);
  if (!a || !b) return null;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const lane = plan.grid.lane_width_m;
  const puddle = o.type === "puddle";
  let side = o.lane === 0 ? 0 : o.lane <= 2 ? (o.lane - 0.5) * lane : -(o.lane - 2.5) * lane;
  // The same as `obstacleSites` of the physics: a puddle is wider than its lane, but stays on the road.
  const reach = roadWidth(plan.grid) / 2 - PUDDLE_LANE_WIDTH_M / 2;
  if (puddle) side = Math.max(-reach, Math.min(reach, side));
  const pos = Math.min(1, Math.max(0, o.pos));
  return {
    x: a.x + ux * len * pos - uz * side,
    z: a.z + uz * len * pos + ux * side,
    ux,
    uz,
    yaw: Math.atan2(-uz, ux),
    side,
    width: o.lane === 0 ? roadWidth(plan.grid) : puddle ? PUDDLE_LANE_WIDTH_M : lane,
  };
}

type Part = { along: number; side: number; y: number; sx: number; sy: number; sz: number; turn?: number; color?: string };

function layer(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.name = name;
  return mesh;
}

const mat = (color: string) => new THREE.MeshLambertMaterial({ color, flatShading: true });

/**
 * The water. From above it is clear and dark, further away it mirrors the sky (a cheap Fresnel term), with waves
 * that move slowly and a dark wet edge. No light and no shadow map: a mirror does not have a shadow on it.
 */
function water(time: { value: number }): THREE.Material {
  const map = puddleTexture();
  const material = new THREE.MeshBasicMaterial({
    ...(map ? { map } : { color: "#6cc4ff" }), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  if (!map) return material;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.waterTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvPlace = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float waterTime;\nvarying vec3 vPlace;")
      .replace("#include <map_fragment>", `
        float shape = texture2D(map, vMapUv).a;
        float pool = smoothstep(0.42, 0.56, shape);
        float wet = smoothstep(0.08, 0.42, shape);
        vec2 at = vPlace.xz;
        float wave = sin(at.x * 1.9 + sin(at.y * 1.3 + waterTime * 0.9) * 1.6 + waterTime * 1.2)
          + sin(at.y * 2.7 - waterTime * 1.0 + sin(at.x * 0.9 - waterTime * 0.5) * 1.8);
        float flat_ = 1.0 - normalize(cameraPosition - vPlace).y;
        float mirror = clamp(flat_ * flat_ * flat_ + wave * 0.055, 0.0, 1.0);
        vec3 deep = mix(vec3(0.015, 0.23, 0.52), vec3(0.36, 0.74, 1.12), mirror);
        float rim = smoothstep(0.42, 0.5, shape) * (1.0 - smoothstep(0.52, 0.66, shape));
        float spark = smoothstep(1.86, 1.99, wave) * 0.5;
        diffuseColor.rgb = mix(vec3(0.012, 0.016, 0.022), deep + rim * 0.16 + spark, pool);
        diffuseColor.a = mix(wet * 0.5, mix(0.78, 0.96, mirror), pool);`);
  };
  return material;
}

export class ObstacleLayer {
  readonly group = new THREE.Group();
  private readonly plan: CityPlan;
  private readonly meshes: Record<keyof typeof CAPACITY, THREE.InstancedMesh>;
  private key = "";
  /** When each obstacle was first seen, in seconds. Those that were there at the first list do not grow in. */
  private readonly seen = new Map<number, number>();
  private first = true;
  private growing = false;
  private puddles: { p: Placement; length: number }[] = [];
  private last: readonly SceneObstacle[] | null = null;
  private readonly waterTime = { value: 0 };
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly color = new THREE.Color();

  constructor(plan: CityPlan) {
    this.plan = plan;
    this.group.name = "obstacles";
    const puddle = layer(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      water(this.waterTime),
      CAPACITY.puddle,
      "puddles",
    );
    puddle.castShadow = false;
    this.meshes = {
      cone: layer(new THREE.ConeGeometry(0.2, 0.62, 8).translate(0, 0.31, 0), mat("#ff7a1a"), CAPACITY.cone, "cones"),
      band: layer(new THREE.CylinderGeometry(0.125, 0.155, 0.1, 8), mat("#f5f5f0"), CAPACITY.band, "cone-bands"),
      board: layer(new THREE.BoxGeometry(1, 1, 1), mat("#ffffff"), CAPACITY.board, "barrier-boards"),
      leg: layer(new THREE.BoxGeometry(1, 1, 1), mat("#3a3d44"), CAPACITY.leg, "barrier-legs"),
      body: layer(new THREE.BoxGeometry(1, 1, 1), mat("#ffffff"), CAPACITY.body, "crash-bodies"),
      cabin: layer(new THREE.BoxGeometry(1, 1, 1), mat("#24303d"), CAPACITY.cabin, "crash-cabins"),
      puddle,
      sign: layer(new THREE.ConeGeometry(0.42, 0.06, 3).rotateX(Math.PI / 2).translate(0, 0.38, 0), mat("#e8322a"), CAPACITY.sign, "warning-signs"),
    };
    withColors(this.meshes.board);
    withColors(this.meshes.body);
    this.group.add(...Object.values(this.meshes));
  }

  get counts(): Record<string, number> {
    return Object.fromEntries(Object.entries(this.meshes).map(([k, v]) => [k, v.count]));
  }

  /** True when the obstacles that are drawn changed (or are growing in). */
  update(list: readonly SceneObstacle[], now = performance.now() / 1000): boolean {
    this.waterTime.value = now % 1000;
    if (list === this.last && !this.growing) return false;
    this.last = list;
    const key = list.map((o) => `${o.id}:${o.type}:${o.segment}:${o.lane}:${o.pos}:${o.length ?? 0}`).join("|");
    if (key === this.key && !this.growing) return false;
    this.key = key;
    // New obstacles grow in (an earthquake breaks the road while you watch); the first list does not.
    const ids = new Set(list.map((o) => o.id));
    for (const o of list) if (!this.seen.has(o.id)) this.seen.set(o.id, this.first ? -Infinity : now);
    for (const id of [...this.seen.keys()]) if (!ids.has(id)) this.seen.delete(id);
    this.first = false;
    this.growing = false;
    const parts: Record<keyof typeof CAPACITY, Part[]> = { cone: [], band: [], board: [], leg: [], body: [], cabin: [], puddle: [], sign: [] };
    const placed: { p: Placement; parts: typeof parts; f: number }[] = [];
    this.puddles = [];
    for (const o of list) {
      const p = placeObstacle(this.plan, o);
      if (!p) continue;
      const own: typeof parts = { cone: [], band: [], board: [], leg: [], body: [], cabin: [], puddle: [], sign: [] };
      const junction = isJunction(o);
      if (o.type === "road_work") junction ? this.closedJunction(own) : this.roadWork(own, o.length ?? 0);
      else if (o.type === "accident") junction ? this.pileUp(own, o.id) : this.accident(own, o, p);
      else if (o.type === "puddle") {
        const length = junction ? p.width : o.length ?? PUDDLE_LENGTH_M;
        this.puddles.push({ p, length });
        // Half of them are turned around, so two puddles do not look the same.
        own.puddle.push({ along: 0, side: 0, y: 0.03, sx: length, sy: 1, sz: p.width, turn: hash(o.id, 3) > 0.5 ? Math.PI : 0 });
      }
      const age = now - (this.seen.get(o.id) ?? -Infinity);
      const f = age >= APPEAR_S ? 1 : appearScale(age);
      if (age < APPEAR_S) this.growing = true;
      placed.push({ p, parts: own, f });
    }
    for (const key of Object.keys(parts) as (keyof typeof CAPACITY)[]) {
      const mesh = this.meshes[key];
      let n = 0;
      for (const { p, parts: own, f } of placed) {
        for (const part of own[key]) {
          if (n >= CAPACITY[key]) break;
          this.write(mesh, n++, p, part, f);
        }
      }
      mesh.count = n;
      sendInstances(mesh, true);
    }
    return true;
  }

  inPuddle(x: number, z: number): boolean {
    return this.puddles.some(({ p, length }) => {
      const dx = x - p.x;
      const dz = z - p.z;
      const along = dx * p.ux + dz * p.uz;
      const side = -dx * p.uz + dz * p.ux;
      return Math.abs(along) <= length / 2 && Math.abs(side) <= p.width / 2;
    });
  }

  /** One barrier across the road: boards, legs and the cones in front of and behind it. */
  private barrier(out: Record<keyof typeof CAPACITY, Part[]>, at: number): void {
    const half = BARRIER_SPAN_M / 2;
    for (let s = -half, i = 0; s < half; s += 1, i++) {
      out.board.push({ along: at, side: s + 0.5, y: 0.95, sx: 0.12, sy: 0.32, sz: 1, color: i % 2 ? "#e8322a" : "#f5f5f0" });
      out.board.push({ along: at, side: s + 0.5, y: 0.45, sx: 0.12, sy: 0.22, sz: 1, color: i % 2 ? "#f5f5f0" : "#e8322a" });
    }
    for (let s = -half + 0.5; s <= half - 0.5; s += 2.4) out.leg.push({ along: at, side: s, y: 0.55, sx: 0.36, sy: 1.1, sz: 0.08 });
    for (const along of [at - 3.2, at + 3.2]) {
      for (let s = -half + 3; s <= half - 3; s += 2.2) this.cone(out, along, s);
    }
  }

  /** Road work: one barrier, or for a zone the admin drew long a barrier at each end and cones along the edges. */
  private roadWork(out: Record<keyof typeof CAPACITY, Part[]>, length: number): void {
    const half = BARRIER_SPAN_M / 2;
    if (length > 1.5) {
      const reach = length / 2;
      this.barrier(out, -reach);
      this.barrier(out, reach);
      for (let along = -reach + 4; along < reach - 3; along += 4) {
        this.cone(out, along, -half + 1);
        this.cone(out, along, half - 1);
      }
      out.sign.push({ along: -reach - 6, side: -4, y: 0, sx: 1, sy: 1, sz: 1, turn: Math.PI / 2 });
      out.sign.push({ along: reach + 6, side: 4, y: 0, sx: 1, sy: 1, sz: 1, turn: -Math.PI / 2 });
      return;
    }
    this.barrier(out, 0);
    out.sign.push({ along: -6, side: -4, y: 0, sx: 1, sy: 1, sz: 1, turn: Math.PI / 2 });
    out.sign.push({ along: 6, side: 4, y: 0, sx: 1, sy: 1, sz: 1, turn: -Math.PI / 2 });
  }

  /** Road work on a whole junction: a barrier across each side of the solid block, its cones on the road in front. */
  private closedJunction(out: Record<keyof typeof CAPACITY, Part[]>): void {
    const edge = BARRIER_SPAN_M / 2 - 0.1;
    const lines: typeof out = { cone: [], band: [], board: [], leg: [], body: [], cabin: [], puddle: [], sign: [] };
    this.barrier(lines, edge);
    lines.sign.push({ along: edge + 6, side: 4, y: 0, sx: 1, sy: 1, sz: 1, turn: -Math.PI / 2 });
    for (let quarter = 0; quarter < 4; quarter++) this.turned(out, lines, (quarter * Math.PI) / 2);
  }

  /** An accident on a whole junction: crashed cars all over it, and cones across each road. */
  private pileUp(out: Record<keyof typeof CAPACITY, Part[]>, id: number): void {
    for (const [i, [along, side]] of [[0, 0], [6, 5], [-6, 5], [6, -5], [-6, -5]].entries()) {
      const paint = ["#d0533f", "#3f6fb5", "#e4e6ea", "#2e333b", "#5c9a7f"][(id + i) % 5];
      const turn = hash(id * 31 + i, 9) * Math.PI;
      out.body.push({ along: along!, side: side!, y: 0.62, sx: 4.4, sy: 0.8, sz: 1.85, turn, color: paint });
      out.cabin.push({ along: along!, side: side!, y: 1.3, sx: 2.1, sy: 0.6, sz: 1.6, turn });
    }
    const lines: typeof out = { cone: [], band: [], board: [], leg: [], body: [], cabin: [], puddle: [], sign: [] };
    const edge = BARRIER_SPAN_M / 2;
    for (let s = -edge + 1; s <= edge - 1; s += 1.8) this.cone(lines, edge - 0.2, s);
    lines.sign.push({ along: edge + 5, side: 0, y: 0, sx: 1, sy: 1, sz: 1, turn: -Math.PI / 2 });
    for (let quarter = 0; quarter < 4; quarter++) this.turned(out, lines, (quarter * Math.PI) / 2);
  }

  /** Adds parts, turned around the middle of the obstacle. */
  private turned(out: Record<keyof typeof CAPACITY, Part[]>, parts: Record<keyof typeof CAPACITY, Part[]>, angle: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const key of Object.keys(parts) as (keyof typeof CAPACITY)[]) {
      for (const part of parts[key]) {
        out[key].push({ ...part, along: part.along * cos + part.side * sin, side: part.side * cos - part.along * sin, turn: (part.turn ?? 0) + angle });
      }
    }
  }

  /** An accident: a crashed car, or a row of them along the length the admin drew. */
  private accident(out: Record<keyof typeof CAPACITY, Part[]>, o: SceneObstacle, p: Placement): void {
    const cars = o.length === undefined ? 1 : Math.max(1, Math.round(o.length / CAR_SPACING_M));
    const reach = p.width / 2 - 0.4;
    for (let i = 0; i < cars; i++) {
      const at = (i - (cars - 1) / 2) * CAR_SPACING_M;
      const paint = ["#d0533f", "#3f6fb5", "#e4e6ea", "#2e333b", "#5c9a7f"][Math.floor(hash(o.id * 31 + i, 5) * 5)];
      const turn = (o.lane === 0 ? 1.15 : 0.6) * (hash(o.id * 31 + i, 9) > 0.5 ? 1 : -1);
      out.body.push({ along: at, side: 0, y: 0.62, sx: 4.4, sy: 0.8, sz: 1.85, turn, color: paint });
      out.cabin.push({ along: at - 0.25, side: 0, y: 1.3, sx: 2.1, sy: 0.6, sz: 1.6, turn });
    }
    const first = -((cars - 1) / 2) * CAR_SPACING_M;
    const last = ((cars - 1) / 2) * CAR_SPACING_M;
    for (const along of [first - 3.4, last + 3.4]) {
      for (let s = -reach; s <= reach + 0.01; s += Math.max(1.1, (2 * reach) / 3)) this.cone(out, along, s);
    }
    out.sign.push({ along: first - 8, side: 0, y: 0, sx: 1, sy: 1, sz: 1, turn: Math.PI / 2 });
  }

  private cone(out: Record<keyof typeof CAPACITY, Part[]>, along: number, side: number): void {
    out.cone.push({ along, side, y: 0, sx: 1, sy: 1, sz: 1 });
    out.band.push({ along, side, y: 0.32, sx: 1, sy: 1, sz: 1 });
  }

  private write(mesh: THREE.InstancedMesh, i: number, p: Placement, part: Part, f = 1): void {
    const rx = -p.uz;
    const rz = p.ux;
    // While it grows in, a part also drops from a little above and keeps its centre (the whole obstacle shrinks to its middle).
    const pos = new THREE.Vector3(
      p.x + (p.ux * part.along + rx * part.side) * f,
      part.y * f + (1 - Math.min(1, f)) * 1.5,
      p.z + (p.uz * part.along + rz * part.side) * f,
    );
    this.q.setFromAxisAngle(this.up, p.yaw + (part.turn ?? 0));
    this.m.compose(pos, this.q, new THREE.Vector3(part.sx * f, part.sy * f, part.sz * f));
    mesh.setMatrixAt(i, this.m);
    if (part.color) mesh.setColorAt(i, this.color.set(part.color));
  }
}
