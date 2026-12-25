import * as THREE from "three";
import { hash } from "./city.ts";
import type { GroundShadows } from "./ground-shadows.ts";
import { placeInstance, sendInstances, withColors, type ViewTest } from "./pool.ts";
import { yawOf } from "./pose.ts";
import type { SceneCar } from "./types.ts";

const PAINT = ["#e4e6ea", "#b7bec9", "#5d6878", "#d0533f", "#3f6fb5", "#e0b546", "#2e333b", "#5c9a7f", "#f08a4b"].map((c) => new THREE.Color(c));
const OFFROAD = new THREE.Color("#7b8089");

/** All cars in three draw calls. The places are made once and used again; cars out of view are not sent. */
export class CarLayer {
  readonly group = new THREE.Group();
  private readonly body: THREE.InstancedMesh;
  private readonly cabin: THREE.InstancedMesh;
  private readonly lights: THREE.InstancedMesh;
  private readonly paints = new Map<number, THREE.Color>();
  readonly capacity: number;

  constructor(capacity = 256) {
    this.capacity = capacity;
    const box = new THREE.BoxGeometry(1, 1, 1);
    const mat = (color: string) => new THREE.MeshLambertMaterial({ color });
    this.body = new THREE.InstancedMesh(box, mat("#ffffff"), capacity);
    this.cabin = new THREE.InstancedMesh(box, mat("#24303d"), capacity);
    // Only the side of the lights that looks forward.
    this.lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: "#fff3c4" }), capacity);
    for (const mesh of [this.body, this.cabin, this.lights]) {
      mesh.castShadow = mesh !== this.lights;
      mesh.count = 0;
      mesh.frustumCulled = false;
    }
    withColors(this.body);
    this.body.name = "car-bodies";
    this.group.add(this.body, this.cabin, this.lights);
  }

  /** In the shadow map, or not (then each car gets a spot on the ground). */
  castShadows(on: boolean): void {
    this.body.castShadow = this.cabin.castShadow = on;
  }

  private paintOf(car: SceneCar): THREE.Color {
    if (car.offroad) return OFFROAD;
    let paint = this.paints.get(car.id);
    if (!paint) this.paints.set(car.id, (paint = PAINT[Math.floor(hash(car.id, 11) * PAINT.length)]!));
    return paint;
  }

  update(cars: readonly SceneCar[], view?: ViewTest, spots?: GroundShadows): void {
    let n = 0;
    for (const c of cars) {
      if (n >= this.capacity) break;
      const L = c.length;
      const W = c.width;
      if (view && !view.sees(c.x, 0.8, c.z, L * 0.75)) continue;
      const yaw = yawOf(c.heading);
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      placeInstance(this.body, n, c.x, 0.62, c.z, yaw, W, 0.8, L);
      placeInstance(this.cabin, n, c.x - fx * 0.08 * L, 1.32, c.z - fz * 0.08 * L, yaw, W * 0.84, 0.62, L * 0.48);
      placeInstance(this.lights, n, c.x + fx * (L / 2 + 0.02), 0.7, c.z + fz * (L / 2 + 0.02), yaw, W * 0.8, 0.16, 1);
      this.body.setColorAt(n, this.paintOf(c));
      spots?.add(c.x, 0, c.z, yaw, L * 1.22, W * 1.5, 0.75);
      n++;
    }
    this.body.count = this.cabin.count = this.lights.count = n;
    sendInstances(this.body, true);
    sendInstances(this.cabin);
    sendInstances(this.lights);
  }
}
