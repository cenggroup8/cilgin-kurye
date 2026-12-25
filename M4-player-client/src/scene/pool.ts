import * as THREE from "three";

/**
 * Sends only the used part of an instanced mesh to the graphics chip. Without a range three.js copies the whole
 * buffer, also the places that are empty, in every frame.
 */
export function sendInstances(mesh: THREE.InstancedMesh, colors = false): void {
  const n = mesh.count;
  mesh.visible = n > 0;
  if (n === 0) return;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, n * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (!colors || !mesh.instanceColor) return;
  mesh.instanceColor.clearUpdateRanges();
  mesh.instanceColor.addUpdateRange(0, n * 3);
  mesh.instanceColor.needsUpdate = true;
}

/** Tells three.js now that the instances have colours. Later it would build the material again, in the middle of the game. */
export function withColors(mesh: THREE.InstancedMesh): void {
  mesh.setColorAt(0, new THREE.Color("#ffffff"));
}

const UP = new THREE.Vector3(0, 1, 0);
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3();

/** Writes the place of one instance without making a new object: this runs for every car in every frame. */
export function placeInstance(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number): void {
  mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q.setFromAxisAngle(UP, yaw), s.set(sx, sy, sz)));
}

/** What the camera sees, as balls: for things that share one draw call and so are not sorted out by three.js. */
export class ViewTest {
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();

  from(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  sees(x: number, y: number, z: number, radius: number): boolean {
    this.ball.center.set(x, y, z);
    this.ball.radius = radius;
    return this.frustum.intersectsSphere(this.ball);
  }
}
