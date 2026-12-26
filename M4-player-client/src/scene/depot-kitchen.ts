import type * as THREE from "three";
import { hash, LAWN_TOP } from "./city.ts";
import { teamColor } from "./pose.ts";
import type { Skin } from "./textures.ts";
import type { Town, V } from "./town.ts";
import type { CityPlan } from "./types.ts";

const KRAFT = ["#ffffff", "#f6e6cf", "#ffe9c4"];
const COLOR = {
  white: "#ffffff", steel: "#cfd5da", post: "#aeb8c2", dark: "#4a5058", wood: "#b98a55", brick: "#b8634a", stone: "#e0d5c2",
  line: "#f2c21b", red: "#d93a26", skin: "#e8b48c", apron: "#f7f7f4", plant: "#5fa84a",
};

/** The two lines of the kitchen, in metres along the wall and from it. */
const KITCHEN = { from: 9, unit: 2.2, units: 8 };
const COUNTER = { out: 4.6, top: 1.2 };
const RACK = { from: 9, bays: 6, bay: 3, back: 0.4, depth: 1.5, levels: [0.3, 2.2, 4.1], top: 5.7 };
const LINE_M = 6.6;

/** Nobody looks from higher than this (the camera is 2 m up), so the top of a higher box is not drawn. */
const EYE_M = 2.4;

/** The sides of a box: away from the corner of the depot (+), towards it (-). */
type Side = "+a" | "-a" | "+b" | "-b" | "top" | "bottom";
/** How much smaller the top of a box is than its bottom, in its two directions. */
type Taper = readonly [number, number];

/**
 * Draws in the coordinates of one depot: `a` and `b` are the metres from its two walls, so (0, 0) is the corner
 * between them and the same kitchen fits in all four depots.
 */
class Corner {
  private readonly town: Town;
  private readonly corner: [number, number];
  private readonly sign: [number, number];

  constructor(town: Town, corner: [number, number], sign: [number, number]) {
    this.town = town;
    this.corner = corner;
    this.sign = sign;
  }

  /** A box around (`a`, `b`) that stands on `y`. Only the sides that somebody can see. */
  box(skin: Skin, color: THREE.Color, a: number, b: number, y: number, size: V, sides: readonly Side[], turn = 0, taper: Taper = [1, 1]): void {
    const [w, h, d] = size;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (i: number, j: number, k: number): V => {
      const da = ((i * w) / 2) * (k === 1 ? taper[0] : 1);
      const db = ((j * d) / 2) * (k === 1 ? taper[1] : 1);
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
      const [p, q, r] = corners;
      const out: V = [(p[0] + r[0]) / 2 - middle[0], (p[1] + r[1]) / 2 - middle[1], (p[2] + r[2]) / 2 - middle[2]];
      // The depots are mirror images of each other; the letters and the pictures must not be.
      const left = (q[0] - p[0]) * out[2] - (q[2] - p[2]) * out[0] > 0 ? 0 : 1;
      const uv: [number, number][] = [[left, 0], [1 - left, 0], [1 - left, 1], [left, 1]];
      this.town.face(corners, out, color, skin, (v) => uv[corners.indexOf(v)]!);
    }
  }
}

/** The kitchen of a team: an oven, stoves, menu boards, a counter with orders that are ready, and shelves full of food. */
export function buildKitchen(t: Town, store: CityPlan["stores"][number], size: number): void {
  if (!store.depot) return;
  const xs = store.depot.footprint.map((p) => p[0]!);
  const zs = store.depot.footprint.map((p) => p[1]!);
  const west = Math.min(...xs) < size / 2;
  const north = Math.min(...zs) < size / 2;
  const s = new Corner(t, [west ? Math.max(...xs) : Math.min(...xs), north ? Math.max(...zs) : Math.min(...zs)], [west ? -1 : 1, north ? -1 : 1]);
  const width = Math.max(...xs) - Math.min(...xs);
  const deep = Math.max(...zs) - Math.min(...zs);
  const team = t.color(teamColor(store.team)).lerp(t.color("#ffffff"), 0.1);
  const c = Object.fromEntries(Object.entries(COLOR).map(([name, hex]) => [name, t.color(hex)])) as Record<keyof typeof COLOR, THREE.Color>;
  const kraft = KRAFT.map((hex) => t.color(hex));
  let n = 0;
  const random = () => hash(store.team + 1, ++n, 91);

  // The same thing along both walls: `along` the wall and `out` from it.
  type Put = (skin: Skin, color: THREE.Color, along: number, out: number, y: number, size: V, sides: readonly Side[], turn?: number, taper?: Taper) => void;
  const shelves: { front: Side; ends: readonly Side[]; put: Put } = {
    front: "+a", ends: ["+b", "-b"],
    put: (skin, color, along, out, y, [l, h, d], sides, turn = 0, taper = [1, 1]) => s.box(skin, color, out, along, y, [d, h, l], sides, turn, [taper[1], taper[0]]),
  };
  const kitchen: typeof shelves = {
    front: "+b", ends: ["+a", "-a"],
    put: (skin, color, along, out, y, [l, h, d], sides, turn = 0, taper = [1, 1]) => s.box(skin, color, along, out, y, [l, h, d], sides, turn, taper),
  };

  /** An order that is ready: a paper bag, pizza boxes or a big cup. */
  const order = ({ front, ends, put }: typeof shelves, kind: number, along: number, out: number, y: number, back: readonly Side[] = []) => {
    const turn = (random() - 0.5) * 0.3;
    if (kind < 0.55) {
      const h = 1 + random() * 0.3;
      put("bag", kraft[Math.floor(random() * 3) % 3]!, along, out, y, [0.85, h, 0.65], [front, "top", ...ends, ...back], turn, [0.94, 0.3]);
    } else if (kind < 0.85) {
      const boxes = 2 + Math.floor(random() * 3);
      put("pizzaStack", c.white, along, out, y, [1.1, boxes * 0.22, 1.1], [front, ...ends, ...back], turn);
      put("pizzaBox", c.white, along, out, y + boxes * 0.22 - 0.02, [1.1, 0.02, 1.1], ["top"], turn);
    } else {
      put("plain", c.red, along, out, y, [0.42, 0.72, 0.42], [front, ...ends, ...back], 0, [1.3, 1.3]);
      put("plain", c.white, along, out, y + 0.72, [0.6, 0.1, 0.6], [front, "top", ...back]);
    }
  };

  // The kitchen: stoves at the wall, the hood over them and the lit menu above it.
  {
    const { front, ends, put } = kitchen;
    const long = KITCHEN.units * KITCHEN.unit;
    const mid = KITCHEN.from + long / 2;
    for (let i = 0; i < KITCHEN.units; i++) {
      put("stove", c.white, KITCHEN.from + (i + 0.5) * KITCHEN.unit, 1.1, 0, [KITCHEN.unit, 1.9, 1.4], [front, "top"]);
    }
    for (const i of [1, 4, 6]) put("plain", c.dark, KITCHEN.from + (i + 0.5) * KITCHEN.unit, 1.1, 1.9, [0.9, 0.45, 0.8], [front, "top"]);
    for (let i = 0; i < 4; i++) {
      put("awning", c.white, KITCHEN.from + (i + 0.5) * (long / 4), 1.5, 3.1, [long / 4, 1.1, 2.3], i === 0 || i === 3 ? [front, "bottom", ...ends] : [front, "bottom"], 0, [1, 0.35]);
    }
    put("service", c.white, mid, 2.75, 3, [5.6, 1.4, 0.16], [front, ...ends]);
    for (const [i, food] of (["burger", "pizza", "durum", "menu", "burger", "pizza"] as const).entries()) {
      put(food, c.white, mid + (i - 2.5) * 2.95, 0.45, 4.75, [2.7, 2.7, 0.16], [front]);
    }

    // The counter where the couriers get the orders, and the cooks behind it.
    put("paint", team, mid, COUNTER.out, 0, [long, COUNTER.top - 0.12, 1.1], [front, ...ends]);
    put("plain", c.white, mid, COUNTER.out, COUNTER.top - 0.12, [long + 0.3, 0.12, 1.4], [front, "top", ...ends]);
    const cooks = [KITCHEN.from + 4.1, KITCHEN.from + 12.6];
    for (const [i, kind] of [0.1, 0.6, 0.2, 0.9, 0.3, 0.7, 0.4, 0.1, 0.65, 0.95, 0.5].entries()) {
      const along = KITCHEN.from + 0.9 + i * 1.58;
      if (cooks.every((cook) => Math.abs(cook - along) > 0.8)) order(kitchen, kind, along, COUNTER.out, COUNTER.top);
    }
    for (const along of cooks) {
      put("paint", c.apron, along, 3.2, 1, [0.66, 0.85, 0.42], [front, ...ends], 0, [1.15, 1]);
      put("paint", team, along, 3.42, 1, [0.46, 0.62, 0.02], [front]);
      put("paint", c.skin, along, 3.2, 1.85, [0.38, 0.4, 0.36], [front, ...ends]);
      put("paint", c.white, along, 3.2, 2.22, [0.42, 0.5, 0.4], [front, ...ends], 0, [1.45, 1.45]);
    }

    // Cold drinks.
    for (let i = 0; i < 3; i++) put("fridge", c.white, KITCHEN.from + long + 2.6 + i * 2.35, 1.15, 0, [2.2, 3, 1.5], [front, ...(i === 0 || i === 2 ? ends : [])]);
  }

  // Shelves with orders on the other wall.
  {
    const { front, ends, put } = shelves;
    const long = RACK.bays * RACK.bay;
    const middle = RACK.back + RACK.depth / 2;
    for (let i = 0; i <= RACK.bays; i++) put("plain", c.post, RACK.from + i * RACK.bay, RACK.back + RACK.depth, 0, [0.12, RACK.top, 0.12], [front]);
    for (const y of RACK.levels) {
      put("plain", team, RACK.from + long / 2, middle, y - 0.16, [long, 0.16, RACK.depth], y > EYE_M ? [front, "bottom"] : [front, "top"]);
      for (let k = 0; k < RACK.bays * 2; k++) {
        if (random() < 0.13) continue;
        order(shelves, random(), RACK.from + (k + 0.5) * (RACK.bay / 2), middle + 0.1, y);
      }
    }
    // Boxes of vegetables.
    for (let i = 0; i < 3; i++) {
      const along = RACK.from + long + 2.2 + i * 2.5;
      const h = [1.5, 1, 0.5][i]!;
      put("plain", c.wood, along, 1.6, 0, [2, h, 1.6], [front, ...ends]);
      put("greens", c.white, along, 1.6, h, [1.9, 0.45, 1.5], [front, "top", ...ends], 0, [0.8, 0.7]);
    }
    // Pictures of the food over the shelves and over the vegetables.
    for (const [i, food] of (["durum", "pizza", "burger", "menu", "pizza", "durum", "burger"] as const).entries()) {
      put(food, c.white, RACK.from + 1.6 + i * 2.5, 0.45, 5.75, [1.8, 1.8, 0.14], [front]);
    }
    for (const [i, food] of (["burger", "menu"] as const).entries()) put(food, c.white, RACK.from + long + 2.9 + i * 3.6, 0.45, 3.4, [3.2, 3.2, 0.16], [front]);

    // Tables where the orders are packed, and the warm bags of the team next to them.
    for (let i = 0; i < 3; i++) {
      const along = RACK.from + 2.4 + i * 6;
      put("plain", c.steel, along, COUNTER.out, 0.85, [4.2, 0.12, 1.3], [front, "top", ...ends]);
      for (const side of [-1.9, 1.9]) put("plain", c.dark, along + side, COUNTER.out + 0.5, 0, [0.12, 0.85, 0.12], [front, ...ends]);
      for (const [k, kind] of [0.1, 0.6, 0.3].entries()) order(shelves, kind, along - 1.35 + k * 1.35, COUNTER.out, 0.97);
      if (i < 2) for (const y of i === 0 ? [0, 0.95] : [0]) put("thermal", team, along + 3, COUNTER.out, y, [1.05, 0.95, 1.05], [front, "top", ...ends]);
    }
    for (const w of [shelves, kitchen]) w.put("plain", c.line, (9 + width - 2) / 2, LINE_M, 0.02, [width - 11, 0.02, 0.16], ["top"]);
  }

  // Laid tables with a bench on both sides, for the guests, and plants between them.
  const round: readonly Side[] = ["+a", "-a", "+b", "-b"];
  const table = (a: number, b: number) => {
    s.box("cloth", c.white, a, b, 0, [2.1, 0.95, 2.1], round, 0, [0.94, 0.94]);
    s.box("table", c.white, a, b, 0.93, [2.1, 0.03, 2.1], ["top"]);
    for (const side of [-1.7, 1.7]) s.box("plain", c.wood, a + side, b, 0, [0.55, 0.52, 2], [side < 0 ? "-a" : "+a", "+b", "-b", "top"]);
  };
  const plant = (a: number, b: number) => {
    s.box("plain", c.brick, a, b, 0, [0.7, 0.6, 0.7], round, 0, [1.25, 1.25]);
    s.box("plain", c.plant, a, b, 0.55, [1.5, 1.7, 1.5], round, 0.6, [0.15, 0.15]);
  };
  for (const [a, b] of [[10.5, 10.5], [17, 10.5], [10.5, 17], [17, 17], [23.5, 10.5], [10.5, 23.5]] as const) table(a, b);

  // The open sides: a rider leaves the depot with a view of them, so they are not empty either.
  for (const [side, far] of [[shelves, width], [kitchen, deep]] as const) {
    const at = (along: number, out: number): [number, number] => (side === shelves ? [far - out, along] : [along, far - out]);
    const back: Side = side === shelves ? "-a" : "-b";
    table(...at(5, 2.6));
    table(...at(11, 2.6));
    for (const along of [8, 21]) plant(...at(along, 1.6));
    side.put("plain", team, 16.6, far - 1.7, 0, [4.2, 0.95, 1.2], [side.front, back, "top", ...side.ends]);
    for (const [k, kind] of [0.1, 0.6, 0.3].entries()) order(side, kind, 15.2 + k * 1.4, far - 1.7, 0.95, [back]);
    for (const y of [0, 0.95]) side.put("thermal", team, 19.5, far - 1.9, y, [1.05, 0.95, 1.05], [side.front, back, "top", ...side.ends]);
  }

  // Warm bags at the foot of the sign.
  for (const y of [0, 0.95]) s.box("thermal", team, width - 0.95, deep - 0.95, y, [1.05, 0.95, 1.05], [...round, "top"], 0.2);

  // The stone oven in the corner looks at the place where the couriers stop.
  const diagonal = Math.PI / 4;
  s.box("fire", c.white, 3.7, 3.7, 0, [4.2, 4, 4.4], ["+a"], diagonal);
  s.box("plain", c.brick, 3.7, 3.7, 0, [4.2, 4, 4.4], ["+b", "-b"], diagonal);
  s.box("plain", c.stone, 3.7, 3.7, 4, [4.5, 0.3, 4.7], ["+a", "+b", "-b", "bottom"], diagonal);
  s.box("plain", c.brick, 3.4, 3.4, 4.3, [3, 3.6, 3], ["+a", "+b", "-b"], diagonal, [0.45, 0.45]);

  // Beams under the roof and the lamps that hang on them.
  for (let k = 1; k < 5; k++) {
    s.box("plain", c.steel, width / 2, k * 8.2, 7.6, [width, 0.3, 0.25], ["bottom", "+b", "-b"]);
    for (const a of [10, 30]) s.box("paint", c.white, a, k * 8.2, 7.42, [4.5, 0.16, 0.45], ["bottom"]);
  }
}
