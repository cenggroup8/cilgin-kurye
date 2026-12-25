import * as THREE from "three";
import { LAWN_TOP, SIDEWALK_TOP } from "./city.ts";
import { leafTree } from "./meadow.ts";
import { placeInstance, sendInstances, withColors } from "./pool.ts";
import { roadWidth } from "./pose.ts";
import { modelPart, type ModelPart, type Town } from "./town.ts";
import type { CityPlan } from "./types.ts";

export const LEAVES = ["#4f9a46", "#5aa84c", "#3f8a3e", "#6bb458", "#4a8f52"];
const CYCLE_S = 14;
const GREEN_S = 5.5;
const YELLOW_S = 1.5;
const LIGHT = { red: new THREE.Color("#ff3b30"), yellow: new THREE.Color("#ffc02e"), green: new THREE.Color("#3ddc84"), off: new THREE.Color("#2a2d33") };

export interface Signal {
  x: number;
  z: number;
  yaw: number;
  axis: 0 | 1;
}

/**
 * Trees, benches, lamps and traffic lights. Trees go to `base`, the small things to `detail`, which is only
 * drawn near the player. The bulbs change their colour, so they are their own mesh with only the near lights in it.
 */
export class Props {
  readonly group = new THREE.Group();
  readonly signals: Signal[] = [];
  readonly lamps: { x: number; z: number; yaw: number }[] = [];
  private readonly bulbs: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly one = new THREE.Vector3(1, 1, 1);
  private shown = -1;
  private nearX = Infinity;
  private nearZ = Infinity;
  private range = -1;

  constructor(plan: CityPlan, base: Town, detail: Town) {
    this.group.name = "props";
    this.placeStreet(plan);

    const tree = leafTree();
    for (const t of base.trees) {
      this.m.compose(new THREE.Vector3(t.x, LAWN_TOP, t.z), this.q.setFromAxisAngle(this.up, t.tint * 6.28), new THREE.Vector3(t.s, t.s, t.s));
      base.add(tree, this.m, new THREE.Color(LEAVES[Math.floor(t.tint * LEAVES.length) % LEAVES.length]));
    }

    this.put(detail, [
      modelPart(new THREE.BoxGeometry(1.8, 0.08, 0.45).translate(0, 0.46, 0), "#8a5a36"),
      modelPart(new THREE.BoxGeometry(1.8, 0.4, 0.06).translate(0, 0.76, 0.2), "#8a5a36"),
    ], base.benches, LAWN_TOP);

    this.put(detail, [
      modelPart(new THREE.CylinderGeometry(0.09, 0.13, 6.4, 3, 1, true).translate(0, 3.2, 0), "#4a4f57"),
      modelPart(new THREE.CylinderGeometry(0.06, 0.06, 1.7, 3, 1, true).rotateX(Math.PI / 2).translate(0, 6.3, -0.8), "#4a4f57"),
      modelPart(new THREE.BoxGeometry(0.34, 0.14, 0.62).translate(0, 6.22, -1.6), "#3a3e45"),
    ], this.lamps, SIDEWALK_TOP);

    this.put(detail, [
      modelPart(new THREE.CylinderGeometry(0.1, 0.13, 4.6, 3, 1, true).translate(0, 2.3, 0), "#30343b"),
      modelPart(new THREE.BoxGeometry(0.42, 1.2, 0.3).translate(0, 4.2, -0.05), "#22252a"),
      modelPart(new THREE.PlaneGeometry(0.5, 1.3).translate(0, 4.2, 0.12), "#e8b400"),
    ], this.signals, SIDEWALK_TOP);

    // A bulb is a flat disc on the front of its box: nobody sees it from the side, and a ball costs 20 times more.
    this.bulbs = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.13, 6).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: "#ffffff" }), Math.max(1, this.signals.length * 3),
    );
    withColors(this.bulbs);
    this.bulbs.name = "signal-bulbs";
    this.bulbs.frustumCulled = false;
    this.update(0);
    this.group.add(this.bulbs);
  }

  private put(town: Town, parts: readonly ModelPart[], places: readonly { x: number; z: number; yaw: number }[], y: number): void {
    for (const p of places) town.add(parts, this.at(p.x, y, p.z, p.yaw));
  }

  private at(x: number, y: number, z: number, yaw: number): THREE.Matrix4 {
    this.q.setFromAxisAngle(this.up, yaw);
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this.q, this.one);
  }

  private placeStreet(plan: CityPlan): void {
    const half = roadWidth(plan.grid) / 2;
    const edge = half + 2.6;
    const size = plan.world.size_m;
    const ok = (v: number) => v > -1 && v < size + 1;
    for (const n of plan.nodes) {
      const corners: [number, number, number, 0 | 1][] = [
        [edge, -edge, -Math.PI / 2, 0],
        [edge, edge, Math.PI, 1],
        [-edge, edge, Math.PI / 2, 0],
        [-edge, -edge, 0, 1],
      ];
      for (const [dx, dz, yaw, axis] of corners) {
        const x = n.x + dx;
        const z = n.z + dz;
        if (ok(x) && ok(z)) this.signals.push({ x, z, yaw, axis });
      }
    }
    const byId = new Map(plan.nodes.map((n) => [n.id, n]));
    for (const s of plan.segments) {
      const a = byId.get(s.a)!;
      const b = byId.get(s.b)!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      for (const side of [-1, 1]) {
        for (let d = 25; d < len - 20; d += 25) {
          const x = a.x + ux * d - uz * side * edge;
          const z = a.z + uz * d + ux * side * edge;
          if (!ok(x) || !ok(z)) continue;
          this.lamps.push({ x, z, yaw: Math.atan2(-uz * side, ux * side) });
        }
      }
    }
  }

  /** The colours of the traffic lights, and only the lights within `range` metres of (`x`, `z`). */
  update(time: number, x = 0, z = 0, range = Infinity): void {
    const t = time % CYCLE_S;
    const on = (axis: 0 | 1) => {
      const local = (t + (axis ? CYCLE_S / 2 : 0)) % CYCLE_S;
      return local < GREEN_S ? 2 : local < GREEN_S + YELLOW_S ? 1 : 0;
    };
    const state = on(0) * 3 + on(1);
    const moved = Math.abs(x - this.nearX) + Math.abs(z - this.nearZ) > 12 || range !== this.range;
    if (state === this.shown && !moved) return;
    this.shown = state;
    this.nearX = x;
    this.nearZ = z;
    this.range = range;
    let n = 0;
    for (const s of this.signals) {
      if (Math.abs(s.x - x) > range + 12 || Math.abs(s.z - z) > range + 12) continue;
      const lamp = on(s.axis);
      const f = { x: Math.sin(s.yaw) * -0.215, z: Math.cos(s.yaw) * -0.215 };
      for (let k = 0; k < 3; k++) {
        placeInstance(this.bulbs, n, s.x + f.x, SIDEWALK_TOP + 4.58 - k * 0.38, s.z + f.z, s.yaw, 1, 1, 1);
        this.bulbs.setColorAt(n++, k !== lamp ? LIGHT.off : k === 0 ? LIGHT.red : k === 1 ? LIGHT.yellow : LIGHT.green);
      }
    }
    this.bulbs.count = n;
    sendInstances(this.bulbs, true);
  }
}
