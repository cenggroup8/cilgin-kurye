import * as THREE from "three";
import { playerColor, teamColor } from "./pose.ts";
import { LAWN_TOP } from "./city.ts";
import type { CityPlan } from "./types.ts";

/** The stripes go from the middle of the posts (8 m) to the ground. */
export const GATE_TOP = 4;
const ALPHA = { ground: 0.8, top: 0.45 };
/** One stripe comes every so many metres. */
const STRIPE_EVERY_M = 5;
/** How much of the stripe each block in a row of the picture has; all others are empty. */
const STRIPE = [0.45, 1, 1, 0.45];
const BLOCKS = 16;

/** The colour of the logo; for Alelade its light tone, the dark one of the logo does not look like light. */
export function gateColor(team: number): string {
  return team === 0 ? playerColor(team, 0) : teamColor(team);
}

/** The two open sides of a depot, from the outer corner, where they meet, to the building: [x, z] to [x, z]. */
export function gateSides(store: CityPlan["stores"][number], size: number): [[number, number], [number, number]][] {
  if (!store.depot) return [];
  const xs = store.depot.footprint.map((p) => p[0]);
  const zs = store.depot.footprint.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const [x, farX] = x0 < size / 2 ? [x0, x1] : [x1, x0];
  const [z, farZ] = z0 < size / 2 ? [z0, z1] : [z1, z0];
  return [[[x, z], [farX, z]], [[x, z], [x, farZ]]];
}

/** Slanted stripes of small blocks with wide gaps, white: the colour of the team comes from the corners of the shape. */
function stripes(): THREE.DataTexture {
  const data = new Uint8Array(BLOCKS * BLOCKS * 4);
  for (let y = 0; y < BLOCKS; y++) {
    for (let x = 0; x < BLOCKS; x++) {
      data.set([255, 255, 255, Math.round(255 * (STRIPE[(x + y) % BLOCKS] ?? 0))], (y * BLOCKS + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, BLOCKS, BLOCKS);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Stripes of light in the colour of the team in the open sides of its depot: only this team can ride
 * in, for the others it is a wall (`closedDepots` of the physics). One mesh for each team, in
 * `userData.team`, because a player does not see those of the own depot (`showGates`).
 */
export function buildDepotGates(plan: CityPlan): THREE.Group {
  const group = new THREE.Group();
  group.name = "depot-gates";
  const material = new THREE.MeshBasicMaterial({
    map: stripes(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  for (const store of plan.stores) {
    const { r, g, b } = new THREE.Color(gateColor(store.team));
    const position: number[] = [];
    const uv: number[] = [];
    const rgba: number[] = [];
    const index: number[] = [];
    for (const [a, c] of gateSides(store, plan.world.size_m)) {
      const first = position.length / 3;
      const u = Math.hypot(c[0] - a[0], c[1] - a[1]) / STRIPE_EVERY_M;
      const [v0, v1] = [LAWN_TOP / STRIPE_EVERY_M, GATE_TOP / STRIPE_EVERY_M];
      position.push(a[0], LAWN_TOP, a[1], c[0], LAWN_TOP, c[1], c[0], GATE_TOP, c[1], a[0], GATE_TOP, a[1]);
      uv.push(0, v0, u, v0, u, v1, 0, v1);
      for (const alpha of [ALPHA.ground, ALPHA.ground, ALPHA.top, ALPHA.top]) rgba.push(r, g, b, alpha);
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    if (index.length === 0) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(rgba, 4));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.team = store.team;
    group.add(mesh);
  }
  return group;
}

/** A player sees the stripes of the other teams only; without an own team all of them. */
export function showGates(gates: THREE.Group, ownTeam: number | undefined): void {
  for (const mesh of gates.children) mesh.visible = mesh.userData.team !== ownTeam;
}
