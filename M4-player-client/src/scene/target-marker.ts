import * as THREE from "three";

/**
 * Where the arrow of the compass points to, drawn in the city: a ring on the ground that blinks and
 * sends out a wave. With a package it is
 * the delivery point (amber, `DELIVERY_RADIUS_M` wide, the place where the rider must stop); without, it is the
 * store (the colour of the team, the size of the pick-up area).
 */
export const DELIVERY_RADIUS_M = 4; // TAHMİN: the same as the start value of `game.delivery_radius_m`
export const STORE_RADIUS_M = 10; // the pick-up radius of the stores in contracts/city_plan.json
const DELIVERY_COLOR = "#ffc054";

export interface MarkerLook {
  radius: number;
  color: string;
}

export function markerLook(hasPackage: boolean, teamColor: string): MarkerLook {
  return hasPackage ? { radius: DELIVERY_RADIUS_M, color: DELIVERY_COLOR } : { radius: STORE_RADIUS_M, color: teamColor };
}

/** 0..1 blink: quick on, slower off, twice a second. */
export function blink(seconds: number): number {
  const x = 0.5 + 0.5 * Math.sin(seconds * Math.PI * 2 * 1.2);
  return 0.35 + 0.65 * x * x;
}

/** 0..1 progress of the wave that grows from the middle to the edge, once a second and a half. */
export function wave(seconds: number): number {
  return (seconds % 1.5) / 1.5;
}

export class TargetMarker {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly wave: THREE.Mesh;
  private readonly disc: THREE.Mesh;
  private readonly materials: THREE.MeshBasicMaterial[];
  private look: MarkerLook | null = null;

  constructor() {
    this.group.name = "target-marker";
    this.group.visible = false;
    const material = () =>
      new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.materials = [material(), material(), material()];
    // Unit ring (outer radius 1, thin): scaled to the radius when the look is set.
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2), this.materials[0]!);
    this.wave = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), this.materials[1]!);
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), this.materials[2]!);
    for (const part of [this.ring, this.wave, this.disc]) {
      part.renderOrder = 5;
      this.group.add(part);
    }
  }

  /** Puts the marker on the target (ground height given) or hides it. */
  set(target: { x: number; z: number } | null, ground: number, look: MarkerLook): void {
    if (!target) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(target.x, ground + 0.2, target.z);
    if (!this.look || this.look.radius !== look.radius || this.look.color !== look.color) {
      this.look = look;
      for (const m of this.materials) m.color.set(look.color);
      this.ring.scale.set(look.radius, 1, look.radius);
      this.disc.scale.set(look.radius, 1, look.radius);
    }
  }

  /** The blink and the wave, every frame. */
  update(seconds: number): void {
    if (!this.group.visible || !this.look) return;
    const b = blink(seconds);
    const w = wave(seconds);
    this.materials[0]!.opacity = 0.55 + 0.45 * b;
    this.materials[2]!.opacity = 0.1 + 0.14 * b;
    const r = this.look.radius * (0.25 + 0.75 * w);
    this.wave.scale.set(r, 1, r);
    this.materials[1]!.opacity = 0.8 * (1 - w);
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
  }
}
