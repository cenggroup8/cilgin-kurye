import * as THREE from "three";
import { CITY_COLORS } from "./city.ts";
import { placeInstance, sendInstances, withColors } from "./pool.ts";

const SKID_LIFE = 18;
const SKID_WIDTH = 0.2;
const SKID_STEP_S = 0.2;

interface Skid {
  born: number;
}

interface Puff {
  born: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
}

export class Effects {
  readonly group = new THREE.Group();
  private readonly skidMesh: THREE.InstancedMesh;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly skids: Skid[] = [];
  private readonly puffs: Puff[] = [];
  private skidHead = 0;
  private puffHead = 0;
  private lastPuff = -Infinity;
  private time = 0;
  private seed = 1;
  private skidClock = 0;
  private newestSkid = -Infinity;
  private readonly fresh = new THREE.Color("#121317");
  private readonly road = new THREE.Color(CITY_COLORS.asphalt);
  private readonly c = new THREE.Color();

  constructor(maxSkids = 900, maxPuffs = 120) {
    const skidMat = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), skidMat, maxSkids);
    withColors(this.skidMesh);
    this.skidMesh.count = 0;
    this.skidMesh.frustumCulled = false;
    this.skidMesh.receiveShadow = true;
    this.skidMesh.name = "skids";
    for (let i = 0; i < maxSkids; i++) this.skids.push({ born: -Infinity });

    const puffMat = new THREE.MeshLambertMaterial({ color: "#ffffff", emissive: "#d9d4ca", emissiveIntensity: 0.35, flatShading: true, transparent: true, opacity: 0.75, depthWrite: false });
    this.puffMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0), puffMat, maxPuffs);
    this.puffMesh.count = 0;
    this.puffMesh.frustumCulled = false;
    this.puffMesh.name = "puffs";
    for (let i = 0; i < maxPuffs; i++) this.puffs.push({ born: -Infinity, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0 });
    this.group.add(this.skidMesh, this.puffMesh);
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  skid(ax: number, az: number, bx: number, bz: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05 || len > 4) return;
    const i = this.skidHead;
    this.skidHead = (this.skidHead + 1) % this.skids.length;
    this.skids[i].born = this.newestSkid = this.time;
    this.skidMesh.setColorAt(i, this.fresh);
    placeInstance(this.skidMesh, i, (ax + bx) / 2, 0.016, (az + bz) / 2, Math.atan2(-(bz - az), bx - ax), len + 0.05, 1, SKID_WIDTH);
    this.skidMesh.count = Math.max(this.skidMesh.count, i + 1);
    sendInstances(this.skidMesh, true);
  }

  /** The puffs are made once. A new one takes the place of the oldest. */
  puff(x: number, y: number, z: number, size: number, spread: number, rise: number): void {
    const p = this.puffs[this.puffHead]!;
    this.puffHead = (this.puffHead + 1) % this.puffs.length;
    p.born = this.time;
    p.life = 0.45 + this.random() * 0.35;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = (this.random() - 0.5) * spread;
    p.vy = rise * (0.6 + this.random() * 0.6);
    p.vz = (this.random() - 0.5) * spread;
    p.size = size * (0.7 + this.random() * 0.6);
    this.lastPuff = this.time;
  }

  update(dt: number): void {
    this.time += dt;
    this.fadeSkids(dt);
    if (this.time - this.lastPuff > 1) {
      this.puffMesh.visible = false;
      return;
    }
    let n = 0;
    for (const p of this.puffs) {
      const t = (this.time - p.born) / p.life;
      if (t > 1) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.94;
      p.vz *= 0.94;
      const grow = t < 0.25 ? 1 - Math.pow(1 - t / 0.25, 3) : 1 - Math.pow((t - 0.25) / 0.75, 2);
      const s = Math.max(0.001, p.size * grow);
      placeInstance(this.puffMesh, n++, p.x, p.y, p.z, p.born * 7, s, s, s);
    }
    this.puffMesh.count = n;
    sendInstances(this.puffMesh);
  }

  /** The marks fade in 18 seconds: a few steps in a second are enough, and none when all of them are gone. */
  private fadeSkids(dt: number): void {
    this.skidClock += dt;
    if (this.skidClock < SKID_STEP_S) return;
    this.skidClock = 0;
    const alive = this.time - this.newestSkid < SKID_LIFE + 1;
    this.skidMesh.visible = alive;
    if (!alive) return;
    for (let i = 0; i < this.skidMesh.count; i++) {
      const age = Math.min(1, (this.time - this.skids[i].born) / SKID_LIFE);
      this.c.copy(this.fresh).lerp(this.road, age * age);
      this.skidMesh.setColorAt(i, this.c);
    }
    if (this.skidMesh.instanceColor) this.skidMesh.instanceColor.needsUpdate = true;
  }
}
