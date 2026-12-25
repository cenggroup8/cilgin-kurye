import * as THREE from "three";
import { placeInstance, sendInstances } from "./pool.ts";
import { spotTexture } from "./textures.ts";

/** The shadow moves this far for each metre of height, away from the sun (see the place of the sun in scene.ts). */
export const SHADOW_SLOPE = { x: 0.5, z: -1 / 3 };

/** Soft dark spots under everything that moves, in one draw call: much cheaper than drawing it into the shadow map. */
export class GroundShadows {
  readonly mesh: THREE.InstancedMesh;

  constructor(capacity = 280) {
    const material = new THREE.MeshBasicMaterial({
      color: "#0b0f16", map: spotTexture(), transparent: true, opacity: 0.52, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, capacity);
    this.mesh.name = "ground-shadows";
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  begin(): void {
    this.mesh.count = 0;
  }

  /**
   * Under a motorcycle or a car. `yaw` as in `yawOf`: the thing looks along -z. `tall` is the height of its middle:
   * the spot moves that much away from the sun.
   */
  add(x: number, y: number, z: number, yaw: number, length: number, width: number, tall: number): void {
    if (this.mesh.count >= this.mesh.instanceMatrix.count) return;
    placeInstance(this.mesh, this.mesh.count++, x + SHADOW_SLOPE.x * tall, y + 0.02, z + SHADOW_SLOPE.z * tall, yaw, width, 1, length);
  }

  end(): void {
    sendInstances(this.mesh);
  }
}
