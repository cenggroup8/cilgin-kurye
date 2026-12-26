import * as THREE from "three";

/** The logos of `assets/branding/teams` in one picture, two by two in the order of the team numbers. */
export const TEAM_LOGOS_URL = "./models/team_logos.png";
const EDGE = 4 / 1024; // keeps the colour of the next logo out

/** The part of the picture with the logo of a team: left, bottom, right, top. */
export function logoCorner(team: number): [number, number, number, number] {
  const u = (team % 2) / 2;
  const v = team < 2 ? 0.5 : 0;
  return [u + EDGE, v + EDGE, u + 0.5 - EDGE, v + 0.5 - EDGE];
}

/**
 * One material for every logo in the city (store signs and delivery boxes). The logos keep their own colours:
 * no light and no tone mapping. Nothing is drawn with it until the picture is there.
 */
export const LOGO_MATERIAL = new THREE.MeshBasicMaterial({ toneMapped: false, visible: false });

export async function loadTeamLogos(url = TEAM_LOGOS_URL): Promise<void> {
  const logos = await new THREE.TextureLoader().loadAsync(url);
  logos.colorSpace = THREE.SRGBColorSpace;
  logos.anisotropy = 4;
  LOGO_MATERIAL.map = logos;
  LOGO_MATERIAL.visible = true;
  LOGO_MATERIAL.needsUpdate = true;
}

const PLATE_M = 0.012;

/** A thin plate with round corners in the plane x, y; its front (+z) is at 0. */
function plate(size: number, team: number): THREE.BufferGeometry {
  const h = size / 2;
  const r = size * 0.16;
  const shape = new THREE.Shape()
    .moveTo(-h + r, -h).lineTo(h - r, -h).quadraticCurveTo(h, -h, h, -h + r)
    .lineTo(h, h - r).quadraticCurveTo(h, h, h - r, h)
    .lineTo(-h + r, h).quadraticCurveTo(-h, h, -h, h - r)
    .lineTo(-h, -h + r).quadraticCurveTo(-h, -h, -h + r, -h);
  const g = new THREE.ExtrudeGeometry(shape, { depth: PLATE_M, bevelEnabled: false, curveSegments: 3 });
  const [u0, v0, u1, v1] = logoCorner(team);
  const at = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < at.count; i++) uv.setXY(i, u0 + ((at.getX(i) + h) / size) * (u1 - u0), v0 + ((at.getY(i) + h) / size) * (v1 - v0));
  return g.translate(0, 0, -PLATE_M);
}

// The delivery box of `scooter.glb`, measured from the rear axle (the pivot of "Chassis").
const BOX = { middle: 0.728, back: 0.312, side: 0.24, along: 0.085, backSize: 0.41, sideSize: 0.4 };
const boxes = new Map<number, THREE.BufferGeometry>();

/** The logo of the team on the back and on both sides of the delivery box: one draw call, shared by the team. */
export function boxLogos(team: number): THREE.BufferGeometry {
  let g = boxes.get(team);
  if (g) return g;
  const parts = [
    plate(BOX.backSize, team).translate(0, BOX.middle, BOX.back),
    plate(BOX.sideSize, team).rotateY(Math.PI / 2).translate(BOX.side, BOX.middle, BOX.along),
    plate(BOX.sideSize, team).rotateY(-Math.PI / 2).translate(-BOX.side, BOX.middle, BOX.along),
  ];
  g = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) {
    g.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((p) => [...p.getAttribute(name).array]), size));
  }
  boxes.set(team, g);
  return g;
}
