import * as THREE from "three";
import { playerColor, teamColor } from "./pose.ts";
import { LAWN_TOP } from "./city.ts";
import type { CityPlan } from "./types.ts";

/** The curtain hangs from the middle of the posts (8 m) to the ground. */
export const GATE_TOP = 4;
const EDGE_M = 0.18; // the bright line at the top of the light
const ALPHA = { ground: 0.55, top: 0.22, edge: 0.95 };

/** The colour of the logo; for Alelade its light tone, the dark one of the logo does not look like light. */
export function gateColor(team: number): string {
  return team === 0 ? playerColor(team, 0) : teamColor(team);
}

/** The two open sides of a depot, those at the outer edge of the city: from [x, z] to [x, z]. */
export function gateSides(store: CityPlan["stores"][number], size: number): [[number, number], [number, number]][] {
  if (!store.depot) return [];
  const xs = store.depot.footprint.map((p) => p[0]);
  const zs = store.depot.footprint.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const x = x0 < size / 2 ? x0 : x1;
  const z = z0 < size / 2 ? z0 : z1;
  return [[[x0, z], [x1, z]], [[x, z0], [x, z1]]];
}

/**
 * A curtain of light in the colour of the team in the open sides of its depot: only this team can
 * ride in, for the others it is a wall (`closedDepots` of the physics). All four in one draw call.
 */
export function buildDepotGates(plan: CityPlan): THREE.Mesh {
  const position: number[] = [];
  const rgba: number[] = [];
  const index: number[] = [];
  for (const store of plan.stores) {
    const { r, g, b } = new THREE.Color(gateColor(store.team));
    const strip = (a: [number, number], c: [number, number], y0: number, y1: number, low: number, high: number) => {
      const first = position.length / 3;
      position.push(a[0], y0, a[1], c[0], y0, c[1], c[0], y1, c[1], a[0], y1, a[1]);
      for (const alpha of [low, low, high, high]) rgba.push(r, g, b, alpha);
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    };
    for (const [a, c] of gateSides(store, plan.world.size_m)) {
      strip(a, c, LAWN_TOP, GATE_TOP - EDGE_M, ALPHA.ground, ALPHA.top);
      strip(a, c, GATE_TOP - EDGE_M, GATE_TOP, ALPHA.edge, ALPHA.edge);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(rgba, 4));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  mesh.name = "depot-gates";
  return mesh;
}
