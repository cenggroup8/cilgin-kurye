import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const SCOOTER_URL = "./models/scooter.glb";
export const SCOOTER_NODES = ["Body", "Chassis", "Fork", "FrontWheel", "RearWheel", "Rider", "Head", "TailLight"] as const;
export const TEAM_PAINT = "TeamPaint";

export type ScooterNode = (typeof SCOOTER_NODES)[number];

let template: THREE.Object3D | null = null;

/** The delivery box, measured from the rear axle (the pivot of "Chassis"). The lid is all of it above `rim`. */
export const BOX = { rim: 0.888, half: 0.226, front: -0.123, back: 0.283, floor: 0.6 };

/** The frame of the motorcycle in two parts: with the lid of the box closed it is still one shape. */
export interface BoxShapes {
  /** The shape in the file, that is cut. */
  whole: THREE.BufferGeometry;
  /** The same corners without the triangles of the lid. */
  open: THREE.BufferGeometry;
  lid: THREE.BufferGeometry;
}

let box: BoxShapes | null = null;

export function boxShapes(): BoxShapes | null {
  return box;
}

/** Takes the lid out of the shape that has the box: no new corners, only two shorter lists of triangles. */
export function cutLid(whole: THREE.BufferGeometry): BoxShapes | null {
  const at = whole.getAttribute("position");
  const list = whole.index;
  if (!at || !list) return null;
  const inLid = (i: number) => at.getY(i) > BOX.rim && Math.abs(at.getX(i)) < BOX.half && at.getZ(i) > BOX.front && at.getZ(i) < BOX.back;
  const rest: number[] = [];
  const lid: number[] = [];
  for (let i = 0; i < list.count; i += 3) {
    const t = [list.getX(i), list.getX(i + 1), list.getX(i + 2)];
    (t.every(inLid) ? lid : rest).push(...t);
  }
  if (lid.length === 0) return null;
  const part = (index: number[]) => {
    const g = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(whole.attributes)) g.setAttribute(name, attribute);
    g.setIndex(index);
    g.computeBoundingSphere(); // now, and not in the frame where the box opens for the first time
    return g;
  };
  return { whole, open: part(rest), lid: part(lid) };
}

export function scooterTemplate(): THREE.Object3D | null {
  return template;
}

export function useScooterTemplate(root: THREE.Object3D | null): void {
  if (root) {
    const missing = SCOOTER_NODES.filter((n) => !root.getObjectByName(n));
    if (missing.length) throw new Error(`scooter model misses nodes: ${missing.join(", ")}`);
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = false;
      }
    });
  }
  box = null;
  root?.getObjectByName("Frame")?.traverse((o) => {
    if (!box && o instanceof THREE.Mesh) box = cutLid(o.geometry);
  });
  template = root;
}

export async function loadScooter(url = SCOOTER_URL): Promise<THREE.Object3D> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const root = gltf.scene.getObjectByName("Scooter") ?? gltf.scene;
  useScooterTemplate(root);
  return root;
}
