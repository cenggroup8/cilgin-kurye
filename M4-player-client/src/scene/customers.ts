import * as THREE from "three";
import type { Blocks } from "./blocks.ts";

/** One block of a person: colour, place (x, y, z of its bottom), size (width, height, depth). The face is at -z. */
type Piece = readonly [color: string, x: number, y: number, z: number, w: number, h: number, d: number];

interface Look {
  scale: number;
  skin: string;
  top: string;
  legs: string;
  shoes: string;
  /** Width of the body, 1 = usual. */
  wide?: number;
  /** Hair, hats and what they wear. */
  extras: readonly Piece[];
}

const hair = (color: string): Piece[] => [[color, 0, 1.52, 0.01, 0.42, 0.13, 0.4], [color, 0, 1.28, 0.16, 0.4, 0.28, 0.1]];

/** The customers. Every one is about 17 blocks. */
export const LOOKS: readonly Look[] = [
  // A child with a cap.
  { scale: 0.82, skin: "#f2c199", top: "#ffcf33", legs: "#3478d8", shoes: "#e8452c", extras: [["#e8452c", 0, 1.51, 0.01, 0.42, 0.14, 0.4], ["#e8452c", 0, 1.51, -0.26, 0.34, 0.04, 0.2]] },
  // From the office, with a tie.
  { scale: 1.05, skin: "#e9b88f", top: "#2f3f63", legs: "#27334f", shoes: "#1c1c22", extras: [...hair("#4b2e1c"), ["#ffffff", 0, 0.88, -0.13, 0.17, 0.31, 0.05], ["#d93a26", 0, 0.8, -0.15, 0.07, 0.36, 0.04]] },
  // A grandmother: grey bun and a long dress.
  { scale: 0.93, skin: "#efc4a4", top: "#9a5cc0", legs: "#e6d6c4", shoes: "#5a3b2a", wide: 1.08, extras: [...hair("#dcdde2"), ["#dcdde2", 0, 1.6, 0.06, 0.2, 0.17, 0.2], ["#9a5cc0", 0, 0.26, 0, 0.58, 0.4, 0.42]] },
  // Straight out of bed: striped pyjamas and a sleeping cap.
  { scale: 1.02, skin: "#d9a374", top: "#7fc4ea", legs: "#7fc4ea", shoes: "#ffffff", extras: [["#3f6fd1", 0, 1.5, 0, 0.42, 0.16, 0.4], ["#3f6fd1", 0.08, 1.64, 0.08, 0.24, 0.2, 0.24], ["#ffffff", 0.16, 1.82, 0.14, 0.13, 0.13, 0.13], ["#ffffff", 0, 0.78, 0, 0.48, 0.07, 0.3], ["#ffffff", 0, 0.96, 0, 0.48, 0.07, 0.3]] },
  // From the gym: strong, with a headband.
  { scale: 1.12, skin: "#b87b4f", top: "#ff7a2f", legs: "#24262c", shoes: "#39d07c", wide: 1.3, extras: [["#241a14", 0, 1.53, 0.01, 0.41, 0.1, 0.39], ["#ffffff", 0, 1.44, 0, 0.41, 0.07, 0.39]] },
  // A student with a ponytail and headphones.
  { scale: 0.98, skin: "#f4cda8", top: "#ff6fa5", legs: "#3b3f52", shoes: "#ffffff", extras: [...hair("#c8472b"), ["#c8472b", 0, 1.12, 0.26, 0.15, 0.42, 0.14], ["#22252c", 0.21, 1.3, 0, 0.08, 0.17, 0.17], ["#22252c", -0.21, 1.3, 0, 0.08, 0.17, 0.17]] },
];

const DARK = new THREE.Color("#2a2028");
const MOUTH = new THREE.Color("#7d1f22");
const PALETTE = new Map<string, THREE.Color>();
function color(hex: string): THREE.Color {
  let c = PALETTE.get(hex);
  if (!c) PALETTE.set(hex, (c = new THREE.Color(hex)));
  return c;
}

/** A little larger than life, so they are easy to see from the road. */
const SIZE = 1.1;
const HIP_Y = 0.62;
const SHOULDER_Y = 1.13;
const LEG_M = 0.56;
const ARM_M = 0.36;

const base = new THREE.Matrix4();
const local = new THREE.Matrix4();
const joint = new THREE.Matrix4();
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const at = new THREE.Vector3();
const size = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const NO_TURN = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);

/** How a customer stands now. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Height of the jump, m. */
  jump: number;
  /** Below 1: squeezed on landing, above 1: stretched in the air. */
  stretch: number;
  /** The arms, radians: 0 hangs down, 3 is straight up. */
  rightArm: number;
  leftArm: number;
  /** The legs in the air, radians. */
  kick: number;
  tilt: number;
  fade: number;
}

/** How high over the ground the parcel is that this customer holds up. */
export function handsHeight(look: number): number {
  return LOOKS[look]!.scale * SIZE * 1.72;
}

function put(blocks: Blocks, paint: THREE.Color, x: number, y: number, z: number, w: number, h: number, d: number, fade: number): void {
  blocks.add(local.compose(at.set(x, y, z), NO_TURN, size.set(w, h, d)).premultiply(base), paint, fade);
}

/** A limb that hangs from its joint: `side` turns it out to the side, `swing` to the front. */
function limb(x: number, y: number, side: number, swing: number): void {
  joint.compose(at.set(x, y, 0), turn.setFromEuler(euler.set(Math.PI + swing, 0, side, "ZYX")), ONE).premultiply(base);
}

function onLimb(blocks: Blocks, paint: THREE.Color, along: number, z: number, w: number, h: number, d: number, fade: number): void {
  blocks.add(local.compose(at.set(0, along, z), NO_TURN, size.set(w, h, d)).premultiply(joint), paint, fade);
}

export function drawCustomer(blocks: Blocks, which: number, p: Pose): void {
  const look = LOOKS[which]!;
  const { fade } = p;
  const wide = look.wide ?? 1;
  const s = look.scale * SIZE;
  const flat = 1 / Math.sqrt(p.stretch);
  base.compose(at.set(p.x, p.y + p.jump, p.z), turn.setFromAxisAngle(UP, p.yaw), size.set(s * flat, s * p.stretch, s * flat));

  const skin = color(look.skin);
  const top = color(look.top);
  put(blocks, top, 0, 0.58, 0, 0.46 * wide, 0.6, 0.28, fade);
  for (const side of [-1, 1]) {
    limb(side * 0.11 * wide, HIP_Y, side * 0.05, side * p.kick);
    onLimb(blocks, color(look.legs), 0, 0, 0.17, LEG_M, 0.19, fade);
    onLimb(blocks, color(look.shoes), LEG_M - 0.03, 0.04, 0.18, 0.09, 0.28, fade); // the limb is upside down: its front is +z
    limb(side * 0.275 * wide, SHOULDER_Y, side * (side > 0 ? p.rightArm : p.leftArm), 0);
    onLimb(blocks, top, 0, 0, 0.13, ARM_M, 0.14, fade);
    onLimb(blocks, skin, ARM_M, 0, 0.11, 0.19, 0.12, fade);
  }

  // The head nods and tilts with everything on it.
  joint.compose(at.set(0, 1.17, 0), turn.setFromEuler(euler.set(0, 0, p.tilt, "ZYX")), ONE).premultiply(base);
  onLimb(blocks, skin, 0, 0, 0.38, 0.38, 0.36, fade);
  for (const x of [-0.09, 0.09]) blocks.add(local.compose(at.set(x, 0.19, -0.18), NO_TURN, size.set(0.055, 0.085, 0.03)).premultiply(joint), DARK, fade);
  blocks.add(local.compose(at.set(0, 0.07, -0.18), NO_TURN, size.set(0.14, 0.075, 0.03)).premultiply(joint), MOUTH, fade);
  for (const [paint, x, y, z, w, h, d] of look.extras) {
    if (y < 1.1) put(blocks, color(paint), x, y, z, w * wide, h, d, fade);
    else blocks.add(local.compose(at.set(x, y - 1.17, z), NO_TURN, size.set(w, h, d)).premultiply(joint), color(paint), fade);
  }
}

/** A colourful food box with a handle, about 1 x 1 x 1 around the middle of its bottom. */
const PARCEL: readonly Piece[] = [
  ["#e8372a", 0, 0, 0, 0.92, 0.62, 0.8],
  ["#ffc62e", 0, 0.2, 0, 0.95, 0.16, 0.83],
  ["#ffc62e", 0, 0.62, 0, 0.8, 0.13, 0.68],
  ["#fff3d9", 0, 0.12, 0, 0.3, 0.34, 0.86],
  ["#e8372a", 0, 0.75, 0, 0.44, 0.17, 0.1],
];

export function drawParcel(blocks: Blocks, x: number, y: number, z: number, yaw: number, scale: number, fade = 1): void {
  if (scale <= 0.01) return;
  base.compose(at.set(x, y, z), turn.setFromAxisAngle(UP, yaw), size.set(scale, scale, scale));
  for (const [paint, px, py, pz, w, h, d] of PARCEL) put(blocks, color(paint), px, py, pz, w, h, d, fade);
}
