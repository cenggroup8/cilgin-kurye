import * as THREE from "three";

/**
 * The outer wall of the physics (M3 `OUTER_WALL_MARGIN_M`): a motorcycle that leaves the city
 * hits an invisible wall 10 m outside the edge roads and falls. Here it is drawn, so the player
 * can see where the world ends. The physics wall is thin, so this one is too.
 */
export const OUTER_WALL_MARGIN_M = 10;
const HEIGHT_M = 1.6;
const THICKNESS_M = 0.5;

export function buildBoundary(size: number): THREE.Group {
  const group = new THREE.Group();
  group.name = "outer-wall";
  const stone = new THREE.MeshStandardMaterial({ color: "#8c8f96", flatShading: true, roughness: 0.9 });
  const stripe = new THREE.MeshStandardMaterial({ color: "#e8322a", flatShading: true, roughness: 0.7 });
  const lo = -OUTER_WALL_MARGIN_M;
  const hi = size + OUTER_WALL_MARGIN_M;
  const length = hi - lo + THICKNESS_M;
  const sides: [number, number, boolean][] = [
    [(lo + hi) / 2, lo, true], // north
    [(lo + hi) / 2, hi, true], // south
    [lo, (lo + hi) / 2, false], // west
    [hi, (lo + hi) / 2, false], // east
  ];
  for (const [x, z, alongX] of sides) {
    const w = alongX ? length : THICKNESS_M;
    const d = alongX ? THICKNESS_M : length;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, HEIGHT_M, d), stone);
    wall.position.set(x, HEIGHT_M / 2, z);
    const top = new THREE.Mesh(new THREE.BoxGeometry(alongX ? length : THICKNESS_M + 0.12, 0.2, alongX ? THICKNESS_M + 0.12 : length), stripe);
    top.position.set(x, HEIGHT_M + 0.1, z);
    wall.castShadow = wall.receiveShadow = true;
    group.add(wall, top);
  }
  return group;
}
