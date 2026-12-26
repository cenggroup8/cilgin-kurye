// The buildings of the game on the admin map, seen from above and a little from the south. The places and
// colours follow the city of the phones (M4 `src/scene/town.ts`), in the metres of the game; `project` puts
// them between the wide roads of this map.

import { STORES } from './city.ts';
import { PITCH, WORLD_SIZE } from './grid-constants.ts';
import { project } from './projection.ts';

type Box = readonly [x0: number, z0: number, x1: number, z1: number];
type Side = 'n' | 's' | 'e' | 'w';

/** What stands on each block (`buildings` in contracts/city_plan.json): houses, apartments and the tower. */
export const BLOCKS = ['hhahh', 'haaah', 'aataa', 'haaah', 'hhahh'] as const;

export interface TownPlan {
  houses: { box: Box; front: Side; wall: string; roof: string; chimney: number }[];
  slabs: { box: Box; wall: string; units: readonly (readonly [number, number])[] }[];
  squares: Box[];
  trees: { x: number; z: number; r: number; light: boolean }[];
}

const HOUSE_WALLS = ['#f6eedd', '#f3e2c4', '#e9efe6', '#f1ddd3', '#e6ebf2', '#f5e9b9'];
const ROOF_TILES = ['#c4543c', '#b5473a', '#cf6a46', '#9e4636', '#a95a3f'];
const APT_WALLS = ['#f0e6d6', '#e7d3b9', '#dfe3e6', '#ead9c6', '#d9cfc2', '#efe1cf'];

/** The same numbers as in the game, so a house has the same place and colour there. */
function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 13, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const pick = (list: readonly string[], ...seed: [number, number, number]) => list[Math.floor(hash(...seed) * list.length) % list.length]!;

/** The quarter of a corner block that belongs to the store. */
const inDepot = (x: number, z: number) => (x < 50 || x > WORLD_SIZE - 50) && (z < 50 || z > WORLD_SIZE - 50);

export function townPlan(): TownPlan {
  const plan: TownPlan = { houses: [], slabs: [], squares: [], trees: [] };
  BLOCKS.forEach((line, row) => [...line].forEach((kind, col) => {
    const id = row * BLOCKS.length + col;
    const [x0, z0, x1, z1] = [col * PITCH + 10, row * PITCH + 10, (col + 1) * PITCH - 10, (row + 1) * PITCH - 10];
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const tree = (x: number, z: number, s: number, light: boolean) => {
      if (!inDepot(x, z)) plan.trees.push({ x, z, r: 3.6 * s, light });
    };
    if (kind === 'h') {
      let k = 0;
      const line = (front: Side, from: number, to: number) => {
        for (let p = from; p < to - 9; k++) {
          const end = Math.min(p + 11 + Math.floor(hash(id, k, 11) * 4), to);
          const box: Box = front === 'n' ? [p, z0 + 4, end, z0 + 14] : front === 's' ? [p, z1 - 14, end, z1 - 4]
            : front === 'w' ? [x0 + 4, p, x0 + 14, end] : [x1 - 14, p, x1 - 4, end];
          const free = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].every(([x, z]) => !inDepot(x!, z!));
          if (end - p >= 9 && free) plan.houses.push({ box, front, wall: pick(HOUSE_WALLS, id, k, 1), roof: pick(ROOF_TILES, id, k, 2), chimney: 0.25 + hash(id, k, 7) * 0.5 });
          p = end + 3 + hash(id, k, 12) * 2;
        }
      };
      line('n', x0 + 4, x1 - 4);
      line('s', x0 + 4, x1 - 4);
      line('w', z0 + 18, z1 - 18);
      line('e', z0 + 18, z1 - 18);
      for (let i = 0; i < 9; i++) tree(x0 + 18 + hash(id, i, 21) * 44, z0 + 18 + hash(id, i, 22) * 44, 0.8 + hash(id, i, 23) * 0.6, hash(id, i, 24) > 0.5);
      return;
    }
    plan.squares.push([x0, z0, x1, z1]);
    if (kind === 't') {
      for (let i = 0; i < 12; i++) tree(cx + Math.cos(i / 6 * Math.PI) * 33, cz + Math.sin(i / 6 * Math.PI) * 33, 0.8, hash(id, i, 70) > 0.5);
      return;
    }
    const boxes: Box[] = [[x0 + 3, z0 + 3, x1 - 3, z0 + 17], [x0 + 3, z1 - 17, x1 - 3, z1 - 3]];
    if (hash(id, 0, 60) >= 0.35) boxes.push([x0 + 3, z0 + 23, x0 + 17, z1 - 23], [x1 - 17, z0 + 23, x1 - 3, z1 - 23]);
    boxes.forEach((box, k) => plan.slabs.push({
      box, wall: pick(APT_WALLS, id, k, 31),
      units: Array.from({ length: 2 + Math.floor(hash(id, k, 32) * 3) }, (_, i) => [hash(id, k, 40 + i), hash(id, k, 50 + i)] as const),
    }));
    for (let i = 0; i < 6; i++) {
      const a = i / 3 * Math.PI + hash(id, i, 62);
      tree(cx + Math.cos(a) * 11, cz + Math.sin(a) * 11, 0.75 + hash(id, i, 63) * 0.4, hash(id, i, 64) > 0.5);
    }
  }));
  return plan;
}

export interface Paint {
  path: Path2D;
  fill: string;
  /** With the thin ink line of a building around it. */
  line: boolean;
}

const WINDOW = '#4a6076';
const LIT = '#ffe2a0';
const FLAT_ROOFS = ['#a39f97', '#b5805f', '#7f9aa3', '#c2a06a'];
const SHADE = 'rgba(23, 20, 31, .26)';

/** The town as a few shapes, one for each colour of each layer, in metres of the drawing. Made once: it never changes. */
export function paintTown(): Paint[] {
  const layers: Map<string, Paint>[] = [];
  const at = (layer: number, fill: string, line = false): Path2D => {
    const colors = (layers[layer] ??= new Map());
    let paint = colors.get(fill);
    if (!paint) colors.set(fill, (paint = { path: new Path2D(), fill, line }));
    return paint.path;
  };
  const poly = (path: Path2D, ...points: (readonly [number, number])[]) => {
    points.forEach(([x, z], i) => (i ? path.lineTo(x, z) : path.moveTo(x, z)));
    path.closePath();
  };
  const rect = (path: Path2D, x0: number, z0: number, x1: number, z1: number) => path.rect(x0, z0, x1 - x0, z1 - z0);
  const placed = (box: Box) => box.map(project) as unknown as Box;
  /** Rows of windows on a wall; some have a light on. */
  const windows = (layer: number, [x0, z0, x1, z1]: Box, cols: number, rows: number, seed: number) => {
    const [w, h] = [(x1 - x0) / cols, (z1 - z0) / rows];
    for (let i = 0; i < cols * rows; i++) {
      const [x, z] = [x0 + (i % cols) * w, z0 + Math.floor(i / cols) * h];
      rect(at(layer, hash(seed, i, 5) > 0.72 ? LIT : WINDOW), x + w * 0.22, z + h * 0.2, x + w * 0.78, z + h * 0.8);
    }
  };
  const plan = townPlan();

  for (const box of plan.squares) {
    const [x0, z0, x1, z1] = placed(box);
    rect(at(0, '#cbbfa5'), x0, z0, x1, z1);
    at(1, '#7fa65c', true).roundRect(x0 + 18, z0 + 18, x1 - x0 - 36, z1 - z0 - 36, 6); // the garden in the middle
  }
  for (const { x, z, r, light } of plan.trees) {
    const [px, pz] = [project(x), project(z)];
    for (const [layer, fill, dx, dz, k] of [[1, SHADE, 1, 1.2, 1], [2, light ? '#4f8a3a' : '#3f7434', 0, 0, 1], [3, light ? '#74ab4e' : '#5b9444', -0.8, -0.9, 0.55]] as const) {
      const path = at(layer, fill);
      path.moveTo(px + dx + r * k, pz + dz);
      path.arc(px + dx, pz + dz, r * k, 0, Math.PI * 2);
    }
  }

  plan.houses.forEach(({ box, front, wall, roof, chimney }, i) => {
    const [x0, z0, x1, z1] = placed(box);
    const xm = (x0 + x1) / 2;
    const eave = z1 - 3;
    rect(at(1, SHADE), x0 + 1.4, z0 + 1.6, x1 + 1.6, z1 + 1.2);
    if (front === 'n' || front === 's') { // the ridge goes from west to east
      const ridge = (z0 + eave) / 2 - 0.4;
      rect(at(4, wall, true), x0, eave - 0.5, x1, z1);
      rect(at(6, roof, true), x0 - 0.5, z0, x1 + 0.5, eave);
      rect(at(7, SHADE), x0 - 0.5, z0, x1 + 0.5, ridge);
    } else { // the pointed wall looks south
      poly(at(4, wall, true), [x0, z1], [x0, eave], [xm, eave - 3], [x1, eave], [x1, z1]);
      poly(at(6, roof, true), [x0 - 0.5, z0 + 3], [xm, z0], [x1 + 0.5, z0 + 3], [x1 + 0.5, eave + 0.3], [xm, eave - 3], [x0 - 0.5, eave + 0.3]);
      poly(at(7, SHADE), [xm, z0], [x1 + 0.5, z0 + 3], [x1 + 0.5, eave + 0.3], [xm, eave - 3]);
    }
    const door = xm + (i % 2 ? 1.6 : -1.6);
    rect(at(5, '#7a4a2e'), door - 0.7, z1 - 2.2, door + 0.7, z1);
    rect(at(5, i % 3 ? WINDOW : LIT), 2 * xm - door - 0.9, z1 - 2, 2 * xm - door + 0.9, z1 - 0.7);
    const cx = x0 + (x1 - x0) * chimney;
    rect(at(8, '#8c5a48', true), cx - 0.6, z0 + 1.2, cx + 0.6, z0 + 3);
  });

  plan.slabs.forEach(({ box, wall, units }, i) => {
    const [x0, z0, x1, z1] = placed(box);
    const wide = x1 - x0 > z1 - z0;
    const edge = z1 - (wide ? 6.4 : 10);
    rect(at(1, SHADE), x0 + 2, z0 + 2.4, x1 + 2.4, z1 + 1.2);
    rect(at(4, wall, true), x0, edge, x1, z1);
    rect(at(5, '#3f5a66'), x0 + 0.4, z1 - 1.8, x1 - 0.4, z1 - 0.2); // the shops
    windows(5, [x0 + 0.6, edge + 0.3, x1 - 0.6, z1 - 2], wide ? 14 : 3, wide ? 2 : 3, i);
    rect(at(6, '#d4cdc0', true), x0 - 0.3, z0, x1 + 0.3, edge);
    rect(at(7, FLAT_ROOFS[Math.floor(hash(i, 3) * FLAT_ROOFS.length)]!), x0 + 0.8, z0 + 1.1, x1 - 0.8, edge - 1.1);
    for (const [u, v] of units) {
      const [ux, uz] = [x0 + 1.8 + u * (x1 - x0 - 6.4), z0 + 1.6 + v * Math.max(0, edge - z0 - 5)];
      rect(at(8, '#c3c7cd', true), ux, uz, ux + 2.8, uz + 1.8);
    }
  });

  for (const { x, z, color } of STORES) { // the hall of the team, with its roof in the colour of the team
    const [dx, dz] = [x === 0 ? 1 : -1, z === 0 ? 1 : -1];
    const [a, b, c, d] = [x + dx * 18, x + dx * 46, z + dz * 18, z + dz * 46].map(project) as [number, number, number, number];
    const [x0, z0, x1, z1] = [Math.min(a, b), Math.min(c, d), Math.max(a, b), Math.max(c, d)];
    rect(at(1, SHADE), x0 + 2, z0 + 2, x1 + 2.2, z1 + 1.6);
    rect(at(4, '#e4e4e0', true), x0, z1 - 5, x1, z1);
    for (let k = 0; k < 3; k++) rect(at(5, '#8b929b'), x0 + 1.4 + k * (x1 - x0 - 1.4) / 3, z1 - 3.6, x0 + (k + 1) * (x1 - x0 - 1.4) / 3, z1);
    rect(at(6, color, true), x0 - 0.6, z0, x1 + 0.6, z1 - 4.4);
    rect(at(7, SHADE), x0 - 0.6, z0, x1 + 0.6, (z0 + z1 - 4.4) / 2);
  }

  // The tower in the middle of the city: a wide base and three boxes of glass, each on the one before.
  const mid = WORLD_SIZE / 2;
  const north = mid - PITCH / 2; // z = 0 of its block
  poly(at(9, SHADE), [mid + 14, north + 40], [mid + 33, north + 56], [mid + 33, north + 78], [mid + 20, north + 82], [mid - 18, north + 82]);
  const stage = (layer: number, half: number, top: number, edge: number, base: number, cols: number, rows: number) => {
    rect(at(layer, '#8fc1d9', true), mid - half, north + edge, mid + half, north + base);
    windows(layer + 1, [mid - half + 0.4, north + edge + 0.4, mid + half - 0.4, north + base - 0.4], cols, rows, 99 + layer);
    rect(at(layer + 2, '#e8e4dc', true), mid - half - 0.5, north + top, mid + half + 0.5, north + edge);
    rect(at(layer + 3, '#a9b4bb'), mid - half + 0.9, north + top + 1.3, mid + half - 0.9, north + edge - 1.3);
  };
  stage(10, 21, 42, 72, 80, 14, 2);
  stage(14, 13.5, 42, 50, 67, 8, 5);
  stage(18, 10.5, 29, 36, 47, 6, 4);
  stage(22, 7.5, 20, 25, 34, 4, 3);
  rect(at(26, '#c9ced6', true), mid - 0.5, north + 15, mid + 0.5, north + 22);
  rect(at(27, '#e3262e', true), mid - 1.1, north + 14, mid + 1.1, north + 16);

  return layers.filter(Boolean).flatMap((colors) => [...colors.values()]);
}
