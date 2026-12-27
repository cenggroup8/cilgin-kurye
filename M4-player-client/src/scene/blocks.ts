import * as THREE from "three";
import { sendInstances, withColors } from "./pool.ts";

/** A block of 1 x 1 x 1 with cut corners; it stands on y = 0 and has no bottom. 22 triangles. */
function block(): THREE.BufferGeometry {
  const cut = 0.32;
  const ring: [number, number][] = [
    [0.5, -cut], [0.5, cut], [cut, 0.5], [-cut, 0.5], [-0.5, cut], [-0.5, -cut], [-cut, -0.5], [cut, -0.5],
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const tri = (points: number[][], n: number[]) => {
    for (const p of points) {
      pos.push(...p);
      nor.push(...n);
    }
  };
  for (let i = 0; i < 8; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % 8]!;
    const len = Math.hypot(bx - ax, bz - az);
    const n = [(bz - az) / len, 0, -(bx - ax) / len];
    tri([[ax, 0, az], [ax, 1, az], [bx, 1, bz]], n);
    tri([[ax, 0, az], [bx, 1, bz], [bx, 0, bz]], n);
    if (i > 0 && i < 7) tri([[ring[0]![0], 1, ring[0]![1]], [bx, 1, bz], [ax, 1, az]], [0, 1, 0]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/**
 * Everything that is built of blocks (customers, food parcels) in ONE draw call, and none while there is
 * nothing to show. A block that fades away loses its pixels in a fine pattern: no sorting and no blending.
 */
export class Blocks {
  readonly mesh: THREE.InstancedMesh;
  private readonly fade: THREE.InstancedBufferAttribute;

  constructor(capacity = 320) {
    const material = new THREE.MeshLambertMaterial();
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float fade;\nvarying float vFade;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFade = fade;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vFade;")
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
if (vFade < 0.99 && vFade <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`)
        // As the food in the depots: it is dark under the roof, and faces should be easy to see.
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * 0.36;");
    };
    const geometry = block();
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(capacity).fill(1), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("fade", this.fade);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = "blocks";
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    withColors(this.mesh);
  }

  begin(): void {
    this.mesh.count = 0;
  }

  add(place: THREE.Matrix4, color: THREE.Color, fade: number): void {
    const n = this.mesh.count;
    if (n >= this.fade.count) return;
    this.mesh.count = n + 1;
    this.mesh.setMatrixAt(n, place);
    this.mesh.setColorAt(n, color);
    this.fade.array[n] = fade;
  }

  end(): void {
    sendInstances(this.mesh, true);
    if (this.mesh.count === 0) return;
    this.fade.clearUpdateRanges();
    this.fade.addUpdateRange(0, this.mesh.count);
    this.fade.needsUpdate = true;
  }
}
