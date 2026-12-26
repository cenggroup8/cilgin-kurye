import * as THREE from "three";
import { LOGO_MATERIAL, logoCorner } from "./team-logos.ts";
import type { CityPlan } from "./types.ts";

/** The sign hangs under the edge of the roof (7.4 m), above the riders. */
export const SIGN_Y = 5.1;
export const SIGN_M = 4.4;
const LOGO_M = 4;
const FRONT_M = 0.22; // just in front of the board

/** Where the sign of a store stands (at the outer corner of its pad) and which way it looks (into the city). */
export function signPlace(store: CityPlan["stores"][number], size: number): THREE.Matrix4 {
  const ox = store.pickup.x < size / 2 ? -1 : 1;
  const oz = store.pickup.z < size / 2 ? -1 : 1;
  return new THREE.Matrix4().makeRotationY(Math.atan2(-ox, -oz)).setPosition(store.pickup.x + ox * 7, 0, store.pickup.z + oz * 7);
}

/** The logos on both sides of the four signs, drawn in one call. Without the picture the boards show only the team colour. */
export function buildTeamSigns(plan: CityPlan): THREE.Mesh {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const h = LOGO_M / 2;
  for (const store of plan.stores) {
    const place = signPlace(store, plan.world.size_m);
    const [u0, v0, u1, v1] = logoCorner(store.team);
    for (const side of [1, -1]) {
      const first = position.length / 3;
      for (const [x, y] of [[-h, -h], [h, -h], [h, h], [-h, h]] as const) {
        position.push(...new THREE.Vector3(x * side, SIGN_Y + y, FRONT_M * side).applyMatrix4(place).toArray());
      }
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, LOGO_MATERIAL);
  mesh.name = "team-signs";
  return mesh;
}
