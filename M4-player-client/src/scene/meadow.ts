import * as THREE from "three";
import { OUTER_WALL_MARGIN_M } from "../physics-model/physics/collide/constants.ts";
import { hash, LAWN_TOP, SIDEWALK_TOP } from "./city.ts";
import { roadWidth } from "./pose.ts";
import { modelPart, type Town, type V } from "./town.ts";
import { LEAVES } from "./props.ts";
import { FENCE_PICTURE_M, fenceTexture } from "./textures.ts";
import type { CityPlan } from "./types.ts";

/**
 * What is around the city: a sidewalk along the outer roads, a white picket fence and behind it a meadow that
 * rises to hills. The fence stands on the outer wall of the physics (M3 `OUTER_WALL_MARGIN_M`), so a motorcycle
 * hits what the player sees.
 */
export const FENCE_M = OUTER_WALL_MARGIN_M;
export const FENCE_TOP_M = 1.3;
/** The lawn starts just in front of the fence. */
const LAWN_FROM_M = FENCE_M - 0.3;
/** How far the meadow goes, metres from the outer road. The hills end above the eyes, so its end is never seen. */
export const MEADOW_M = 240;
const RINGS_M = [LAWN_FROM_M, 24, 46, 80, 125, 180, MEADOW_M];
const SIDE_CELLS = 14;
const PICKET_TOP_M = 1.14;

const smooth = (from: number, to: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Metres outside the square of the outer roads; negative inside the city. */
export function outside(size: number, x: number, z: number): number {
  return Math.max(-x, x - size, -z, z - size);
}

/** Height of the meadow: flat behind the fence, then gentle hills. */
export function meadowHeight(size: number, x: number, z: number): number {
  const d = outside(size, x, z);
  const roll = Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.018 - 0.6) * 0.6 + Math.sin((x - z) * 0.033) * 0.4;
  // It starts at the height of the sidewalk, so there is no gap between them.
  const edge = d <= LAWN_FROM_M + 0.01 ? SIDEWALK_TOP : LAWN_TOP;
  return edge + smooth(24, 130, d) * (6 + 5 * roll) + smooth(110, MEADOW_M, d) * (15 + 9 * roll);
}

type Side = "n" | "s" | "w" | "e";
const SIDES: readonly Side[] = ["n", "s", "w", "e"];

/** Things that stand along a side of the city: `along` the side, `out` metres outside the outer road. */
function sidePoint(size: number, side: Side, along: number, out: number): [number, number] {
  if (side === "n") return [along, -out];
  if (side === "s") return [along, size + out];
  if (side === "w") return [-out, along];
  return [size + out, along];
}

const INWARD: Record<Side, V> = { n: [0, 0, 1], s: [0, 0, -1], w: [1, 0, 0], e: [-1, 0, 0] };
const ALONG: Record<Side, V> = { n: [1, 0, 0], s: [1, 0, 0], w: [0, 0, 1], e: [0, 0, 1] };
const UP: V = [0, 1, 0];
const minus = (v: V): V => [-v[0], -v[1], -v[2]];

function sidewalk(t: Town, size: number, half: number): void {
  const white = t.color("#ffffff");
  const kerb = t.color("#d8d4cc");
  for (const side of SIDES) {
    // The north and south sides take the corners.
    const ends = side === "n" || side === "s" ? LAWN_FROM_M : half;
    for (let from = -ends; from < size + ends - 0.01; ) {
      const to = Math.min(size + ends, from + 50);
      const [ax, az] = sidePoint(size, side, from, half);
      const [bx, bz] = sidePoint(size, side, to, LAWN_FROM_M);
      t.top("sidewalk", Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), SIDEWALK_TOP, white, 2);
      from = to;
    }
    const at = (along: number, y: number): V => {
      const [x, z] = sidePoint(size, side, along, half);
      return [x, y, z];
    };
    for (let from = -half; from < size + half - 0.01; ) {
      const to = Math.min(size + half, from + 50);
      t.face([at(from, 0), at(to, 0), at(to, SIDEWALK_TOP), at(from, SIDEWALK_TOP)], INWARD[side], kerb);
      from = to;
    }
  }
}

/** The posts of the fence. The player is always on the inside, so they have no back. */
function posts(t: Town, size: number): void {
  const white = t.color("#ffffff");
  const [w, y0, y1] = [0.11, SIDEWALK_TOP, SIDEWALK_TOP + FENCE_TOP_M];
  for (const side of SIDES) {
    const n = Math.round((size + 2 * FENCE_M) / FENCE_PICTURE_M);
    for (let i = 0; i <= n; i++) {
      const a = -FENCE_M + (i / n) * (size + 2 * FENCE_M);
      const p = (along: number, out: number, y: number): V => {
        const [x, z] = sidePoint(size, side, a + along, FENCE_M + out);
        return [x, y, z];
      };
      t.face([p(-w, -0.08, y0), p(w, -0.08, y0), p(w, -0.08, y1), p(-w, -0.08, y1)], INWARD[side], white, "paint");
      for (const e of [-1, 1]) {
        t.face([p(e * w, -0.08, y0), p(e * w, 0.12, y0), p(e * w, 0.12, y1), p(e * w, -0.08, y1)], e < 0 ? minus(ALONG[side]) : ALONG[side], white, "paint");
      }
      t.face([p(-w, -0.08, y1), p(w, -0.08, y1), p(0, 0.02, y1 + 0.16)], [INWARD[side][0], 1, INWARD[side][2]], white, "paint");
    }
  }
}

/** The pickets between the posts: one picture for each side of the city, all in one draw call. */
export function buildFence(size: number): THREE.Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const pictures = (size + 2 * FENCE_M) / FENCE_PICTURE_M;
  for (const side of SIDES) {
    // Seen from the inside, from left to right.
    const flip = side === "s" || side === "w";
    const [from, to] = flip ? [size + FENCE_M, -FENCE_M] : [-FENCE_M, size + FENCE_M];
    const [ax, az] = sidePoint(size, side, from, FENCE_M);
    const [bx, bz] = sidePoint(size, side, to, FENCE_M);
    const [y0, y1] = [SIDEWALK_TOP, SIDEWALK_TOP + PICKET_TOP_M];
    pos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
    uv.push(0, 0, pictures, 0, pictures, 1, 0, 0, pictures, 1, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const map = fenceTexture();
  // No light: the fence is as white on its side without sun.
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...(map ? { map } : {}), transparent: true, depthWrite: false }));
  mesh.name = "fence";
  mesh.renderOrder = -1; // before water, smoke and shadows, which are nearer to the player
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Twice the size of a triangle seen from above, negative when it goes around the other way. */
const turn = (a: V, b: V, c: V) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);

/** Rings of flat triangles from the fence to the hills. The corners of the rings are shared, so there are no gaps. */
function ground(t: Town, size: number): void {
  const uv = (p: V): [number, number] => [p[0] / 5, -p[2] / 5];
  const shades = ["#ffffff", "#f1fbe4", "#e6f5d2", "#fbfde9", "#dcefc6"].map((c) => t.color(c));
  const far = t.color("#cfe6c4");
  SIDES.forEach((side, s) => {
    const point = (i: number, r: number): V => {
      const out = RINGS_M[r]!;
      const u = i / SIDE_CELLS;
      let a = -out + u * (size + 2 * out);
      let o = out;
      // The points inside a side move a little, so the hills do not look like a grid.
      if (r > 0 && r < RINGS_M.length - 1 && i > 1 && i < SIDE_CELLS - 1) {
        const room = out - RINGS_M[r - 1]!;
        a += (hash(i, r, s) - 0.5) * 14;
        o += (hash(i, r, s + 9) - 0.5) * room * 0.55;
      }
      const [x, z] = sidePoint(size, side, a, o);
      return [x, meadowHeight(size, x, z), z];
    };
    // The two sides of a mirror pair go around in opposite ways.
    const way = Math.sign(turn(point(0, 0), point(1, 0), point(1, 1)));
    const area = (a: V, b: V, c: V) => way * turn(a, b, c);
    for (let r = 0; r + 1 < RINGS_M.length; r++) {
      for (let i = 0; i < SIDE_CELLS; i++) {
        const [a, b, c, d] = [point(i, r), point(i + 1, r), point(i + 1, r + 1), point(i, r + 1)];
        const mix = r / RINGS_M.length;
        const color = (k: number) => shades[Math.floor(hash(i, r * 7 + k, s + 20) * shades.length)]!.clone().lerp(far, mix * 0.7);
        if (r < 1) {
          const flat = shades[i % 2]!;
          t.face([a, b, c, d], UP, flat, "grass", uv);
        } else if (Math.min(area(a, b, c), area(a, c, d)) > Math.min(area(a, b, d), area(b, c, d))) {
          t.face([a, b, c], UP, color(0), "grass", uv);
          t.face([a, c, d], UP, color(1), "grass", uv);
        } else {
          t.face([a, b, d], UP, color(0), "grass", uv);
          t.face([b, c, d], UP, color(1), "grass", uv);
        }
      }
    }
  });
}

const PINES = ["#2f7a45", "#37864b", "#2a6f42", "#419453"];
const FLOWERS = ["#ffffff", "#ffd84d", "#ff8fb3", "#b79bff", "#ff7a5c"];

/** A tree of 26 triangles. */
export const leafTree = () => [
  modelPart(new THREE.CylinderGeometry(0.2, 0.28, 2.6, 3, 1, true).translate(0, 1.3, 0), "#7a5332"),
  modelPart(new THREE.IcosahedronGeometry(2.4, 0).scale(1, 1.2, 1).translate(0, 4.5, 0)),
];

/** Trees go to `base` (always drawn), bushes, stones and flowers to `detail` (only drawn near the player). */
function plants(base: Town, detail: Town, size: number): void {
  const leaf = leafTree();
  const pine = [
    modelPart(new THREE.CylinderGeometry(0.2, 0.24, 1.6, 3, 1, true).translate(0, 0.8, 0), "#6b4a30"),
    modelPart(new THREE.ConeGeometry(2, 4.2, 6, 1, true).translate(0, 3.2, 0)),
    modelPart(new THREE.ConeGeometry(1.35, 3.4, 6, 1, true).translate(0, 5.6, 0)),
  ];
  const bush = [modelPart(new THREE.IcosahedronGeometry(0.85, 0).scale(1.35, 0.8, 1.1).translate(0, 0.4, 0))];
  const rock = [modelPart(new THREE.OctahedronGeometry(0.6, 0).scale(1.3, 0.8, 1).translate(0, 0.15, 0))];
  const flower = [modelPart(new THREE.PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2).translate(0, 0.28, 0))];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  SIDES.forEach((side, s) => {
    const put = (t: Town, parts: Parameters<Town["add"]>[0], along: number, out: number, scale: number, turn: number, color: string) => {
      const [x, z] = sidePoint(size, side, along, out);
      const y = meadowHeight(size, x, z) - 0.05;
      m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, turn * Math.PI * 2), new THREE.Vector3(scale, scale, scale));
      t.add(parts, m, t.color(color));
    };
    const r = (i: number, k: number) => hash(i + s * 1000, k, 77);
    const pick = (list: readonly string[], v: number) => list[Math.floor(v * list.length) % list.length]!;
    const span = (i: number, n: number, out: number) => -out * 0.6 + ((i + r(i, 1)) / n) * (size + out * 1.2);
    // A loose row of trees near the fence, small groups behind it, woods on the hills.
    for (const { from, count, near, deep, pines, big } of [
      { from: 0, count: 20, near: 16, deep: 14, pines: 0.25, big: 0.9 },
      { from: 100, count: 30, near: 34, deep: 60, pines: 0.5, big: 1.15 },
      { from: 200, count: 30, near: 98, deep: 90, pines: 1, big: 1.7 },
    ]) {
      for (let i = from; i < from + count; i++) {
        const out = near + r(i, 2) * deep;
        const isPine = r(i, 3) < pines;
        const color = pick(isPine ? PINES : LEAVES, r(i, 6));
        put(base, isPine ? (from === 200 ? pine.slice(1) : pine) : leaf, span(i - from, count, out), out, big + r(i, 4) * 0.5, r(i, 5), color);
      }
    }
    for (let i = 300; i < 322; i++) {
      const out = FENCE_M + 1.6 + r(i, 2) * 7;
      put(detail, bush, span(i - 300, 22, out), out, 0.7 + r(i, 4) * 0.7, r(i, 5), pick(LEAVES, r(i, 6)));
    }
    for (let i = 400; i < 406; i++) {
      const out = FENCE_M + 2 + r(i, 2) * 12;
      put(detail, rock, span(i - 400, 6, out), out, 0.6 + r(i, 4) * 0.9, r(i, 5), "#a5a89f");
    }
    // Flowers grow in small groups of one colour.
    for (let i = 500; i < 530; i++) {
      const out = FENCE_M + 1 + r(i, 2) * 8;
      const along = span(i - 500, 30, out);
      const color = pick(FLOWERS, r(i, 6));
      for (let k = 0; k < 5; k++) put(detail, flower, along + (r(i, 10 + k) - 0.5) * 2.6, out + (r(i, 20 + k) - 0.3) * 1.8, 0.8 + r(i, 30 + k) * 0.6, r(i, 40 + k), color);
    }
  });
}

export function buildMeadow(base: Town, detail: Town, plan: CityPlan): void {
  const size = plan.world.size_m;
  sidewalk(base, size, roadWidth(plan.grid) / 2);
  ground(base, size);
  posts(base, size);
  plants(base, detail, size);
}
