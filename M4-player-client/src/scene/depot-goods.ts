import type * as THREE from "three";
import { hash, LAWN_TOP } from "./city.ts";
import { teamColor } from "./pose.ts";
import type { Skin } from "./textures.ts";
import type { Town, V } from "./town.ts";
import type { CityPlan } from "./types.ts";

/** Everything stands this close to the two walls (and to their corner), far from the pick-up circle. */
export const GOODS_DEPTH_M = 4;
export const HEAP_M = 8.4;

const CARTONS = ["#ffffff", "#f3dfc4", "#e2c7a2", "#fff0d8"];
const WOOD = "#b98a55";
const POST = "#4d8fd6";
const BEAM = "#ff8c2b";
const LINE = "#f2c21b";
const STEEL = "#aeb6be";
const DARK = "#3a4048";

const RACK = { from: 8.6, bays: 6, bay: 3.2, back: 0.4, depth: 1.7, levels: [0.16, 2.3, 4.4], top: 6.1 };
/** Nobody looks from higher than this (the camera is 2 m up), so the top of a higher box is not drawn. */
const EYE_M = 2.4;
const UV: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** The sides of a box: away from the corner of the depot (+), towards it (-). */
type Side = "+a" | "-a" | "+b" | "-b" | "top" | "bottom";

/**
 * Draws in the coordinates of one depot: `a` and `b` are the metres from its two walls, so (0, 0) is the corner
 * between them and the same goods fit in all four depots.
 */
class Shelf {
  private readonly town: Town;
  private readonly corner: [number, number];
  private readonly sign: [number, number];

  constructor(town: Town, corner: [number, number], sign: [number, number]) {
    this.town = town;
    this.corner = corner;
    this.sign = sign;
  }

  /** A box around (`a`, `b`) that stands on `y`. Only the sides that somebody can see. */
  box(skin: Skin, color: THREE.Color, a: number, b: number, y: number, size: V, sides: readonly Side[], turn = 0): void {
    const [w, h, d] = size;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (i: number, j: number, k: number): V => {
      const da = (i * w) / 2;
      const db = (j * d) / 2;
      return [this.corner[0] + this.sign[0] * (a + da * cos - db * sin), LAWN_TOP + y + k * h, this.corner[1] + this.sign[1] * (b + da * sin + db * cos)];
    };
    const middle = at(0, 0, 0.5);
    for (const side of sides) {
      if (side === "top" && y + h > EYE_M) continue;
      const s = side[0] === "+" ? 1 : -1;
      const corners: [V, V, V, V] =
        side === "top" ? [at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1)]
        : side === "bottom" ? [at(-1, -1, 0), at(1, -1, 0), at(1, 1, 0), at(-1, 1, 0)]
        : side[1] === "a" ? [at(s, -1, 0), at(s, 1, 0), at(s, 1, 1), at(s, -1, 1)]
        : [at(-1, s, 0), at(1, s, 0), at(1, s, 1), at(-1, s, 1)];
      const out: V = [0, 1, 2].map((i) => (corners[0][i]! + corners[2][i]!) / 2 - middle[i]!) as V;
      this.town.face(corners, out, color, skin, (p) => UV[corners.indexOf(p as V)]!);
    }
  }
}

/** Shelves, cartons, a heap of cargo in the corner and a belt with parcels: what a courier expects in a depot. */
export function stockDepot(t: Town, store: CityPlan["stores"][number], size: number): void {
  if (!store.depot) return;
  const xs = store.depot.footprint.map((p) => p[0]!);
  const zs = store.depot.footprint.map((p) => p[1]!);
  const west = Math.min(...xs) < size / 2;
  const north = Math.min(...zs) < size / 2;
  const s = new Shelf(t, [west ? Math.max(...xs) : Math.min(...xs), north ? Math.max(...zs) : Math.min(...zs)], [west ? -1 : 1, north ? -1 : 1]);
  const width = Math.max(...xs) - Math.min(...xs);
  const team = t.color(teamColor(store.team)).lerp(t.color("#ffffff"), 0.22);
  const paint = Object.fromEntries([WOOD, POST, BEAM, LINE, STEEL, DARK, "#ffffff"].map((c) => [c, t.color(c)])) as Record<string, THREE.Color>;
  const cartons = CARTONS.map((c) => t.color(c));
  let n = 0;
  const random = () => hash(store.team + 1, ++n, 91);
  const carton = () => cartons[Math.floor(random() * cartons.length) % cartons.length]!;

  // The same thing along both walls: `along` the wall and `out` from it.
  const walls = [
    { front: "+a", ends: ["+b", "-b"], put: (skin: Skin, c: THREE.Color, along: number, out: number, y: number, [l, h, d]: V, sides: readonly Side[], turn = 0) => s.box(skin, c, out, along, y, [d, h, l], sides, turn) },
    { front: "+b", ends: ["+a", "-a"], put: (skin: Skin, c: THREE.Color, along: number, out: number, y: number, [l, h, d]: V, sides: readonly Side[], turn = 0) => s.box(skin, c, along, out, y, [l, h, d], sides, turn) },
  ] as const;

  const end = RACK.from + RACK.bays * RACK.bay;
  const middle = RACK.back + RACK.depth / 2;
  for (const { front, ends, put } of walls) {
    for (let i = 0; i <= RACK.bays; i++) {
      put("plain", paint[POST]!, RACK.from + i * RACK.bay, RACK.back + RACK.depth, 0, [0.14, RACK.top, 0.12], [front, ...ends]);
    }
    for (const [k, y] of RACK.levels.entries()) {
      if (k > 0) put("plain", paint[BEAM]!, (RACK.from + end) / 2, middle, y - 0.16, [end - RACK.from, 0.16, RACK.depth], [front, "top", "bottom", ...ends]);
      for (let i = 0; i < RACK.bays; i++) {
        const from = RACK.from + i * RACK.bay + 0.16;
        if (k === 0) put("plain", paint[WOOD]!, from + 1.44, middle, 0, [2.8, 0.16, RACK.depth], [front, "top"]);
        // Two or three cartons, and here and there a free place: somebody works here.
        const count = random() < 0.38 ? 3 : 2;
        const place = 2.88 / count;
        for (let j = 0; j < count; j++) {
          if (random() < 0.12) continue;
          const l = place * (0.78 + random() * 0.16);
          const h = 0.95 + random() * 0.65;
          const own = random() < 0.14;
          put(own ? "crate" : "carton", own ? team : carton(), from + (j + 0.5) * place, middle + 0.05, y, [l, h, 1.35], [front, "top", ...ends]);
        }
      }
    }
    // The safety line on the floor.
    put("plain", paint[LINE]!, (HEAP_M + width - 2) / 2, GOODS_DEPTH_M, 0.02, [width - 2 - HEAP_M, 0.02, 0.16], ["top"]);
  }

  // The cargo in the corner: high at the walls, low in front.
  const cell = 2;
  const start = 1.4;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; i + j < 4; j++) {
      s.box("plain", paint[WOOD]!, start + i * cell, start + j * cell, 0, [1.9, 0.16, 1.9], ["+a", "+b", "top"]);
      let y = 0.16;
      for (let k = 0; k < 4 - i - j; k++) {
        const h = 1.3 + random() * 0.3;
        const w = 1.66 + random() * 0.18;
        const own = random() < 0.16;
        s.box(own ? "crate" : "carton", own ? team : carton(), start + i * cell, start + j * cell, y, [w, h, w], ["+a", "+b", "top"], (random() - 0.5) * 0.24);
        y += h;
      }
    }
  }
  for (const [a, b, w] of [[7.2, 3.1, 0.8], [5, 5.1, 1], [6.1, 4.5, 0.65], [3.2, 7.1, 0.85]] as const) {
    s.box("carton", carton(), a, b, 0, [w, w * 0.8, w], ["+a", "-a", "+b", "-b", "top"], random() * 1.5);
  }

  // A belt that brings the parcels, at the end of one wall.
  const [first, second] = walls;
  const belt = { from: end + 1.2, to: width - 2.4, out: 1.6 };
  const long = belt.to - belt.from;
  second.put("plain", paint[DARK]!, (belt.from + belt.to) / 2, belt.out, 0.86, [long, 0.12, 1.1], ["top"]);
  second.put("plain", paint[STEEL]!, (belt.from + belt.to) / 2, belt.out, 0.7, [long, 0.28, 1.3], [second.front, ...second.ends]);
  for (let x = belt.from + 0.3; x < belt.to; x += (long - 0.6) / 3 - 0.001) {
    second.put("plain", paint[POST]!, x, belt.out + 0.55, 0, [0.14, 0.7, 0.14], [second.front, ...second.ends]);
  }
  for (let x = belt.from + 0.9; x < belt.to - 0.5; x += 1.7) {
    const w = 0.7 + random() * 0.3;
    second.put("carton", carton(), x, belt.out, 0.98, [w, 0.45 + random() * 0.35, 0.75], [second.front, "top", ...second.ends], (random() - 0.5) * 0.3);
  }

  // Pallets that are ready to go, at the end of the other wall.
  for (let p = 0; p < 3; p++) {
    const along = end + 2.4 + p * 2.9;
    first.put("plain", paint[WOOD]!, along, 1.7, 0, [2, 0.16, 2], [first.front, "top", ...first.ends]);
    for (let k = 0; k < [3, 2, 1][p]!; k++) {
      for (const side of [-0.48, 0.48]) {
        const own = random() < 0.2;
        first.put(own ? "crate" : "carton", own ? team : carton(), along + side, 1.7, 0.16 + k * 0.95, [0.92, 0.93, 1.7], [first.front, "top", ...first.ends]);
      }
    }
  }

  // Beams under the roof and the lamps that hang on them.
  for (let k = 1; k < 5; k++) {
    s.box("plain", paint[STEEL]!, width / 2, k * 8.2, 7.6, [width, 0.3, 0.25], ["bottom", "+b", "-b"]);
    for (const a of [10, 30]) s.box("paint", paint["#ffffff"]!, a, k * 8.2, 7.42, [4.5, 0.16, 0.45], ["bottom", "+b", "-b"]);
  }
}
