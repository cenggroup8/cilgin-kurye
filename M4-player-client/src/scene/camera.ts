import * as THREE from "three";
import { Spring } from "./motion.ts";
import { forwardOf, smoothing } from "./pose.ts";

export interface Follow {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

/** How fast the camera follows (1/s). The follow is a smoothing, so at a steady speed it trails by speed / rate. */
export const EYE_RATE = 11;
export const LOOK_RATE = 8;

/**
 * Where the camera wants to be. The zoom out with speed is kept but small (a metre at 20 m/s, and no more above that). The smoothing of the
 * follow used to add the rest: the camera trailed the motorcycle by speed / 11 m, so at 20 m/s it was 6 m behind
 * and not 4. `lead` moves the wanted place ahead by exactly that, so only the chosen zoom is left.
 */
export function chaseSpot(t: Follow): { eye: THREE.Vector3; look: THREE.Vector3 } {
  const f = forwardOf(t.heading);
  const v = Math.min(Math.abs(t.speed), 20);
  const back = 3.6 + v * 0.055;
  const height = 1.95 + v * 0.012;
  const eyeLead = t.speed / EYE_RATE;
  const lookLead = t.speed / LOOK_RATE;
  return {
    eye: new THREE.Vector3(t.x - f.x * back + f.x * eyeLead, height, t.z - f.z * back + f.z * eyeLead),
    look: new THREE.Vector3(t.x + f.x * (3 + lookLead), 1.05, t.z + f.z * (3 + lookLead)),
  };
}

export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  private readonly look = new THREE.Vector3();
  private readonly base = new THREE.Vector3();
  private readonly push = new Spring(0, 2.2, 0.45);
  private placed = false;
  private fov = 60;
  private clock = 0;
  quakeStrength = 0;
  /** What is further away is in the fog and not drawn, metres. The view from above shows everything. */
  view = 1600;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.3, 1600);
  }

  /** The next `follow` starts at its place and does not fly there. */
  restart(): void {
    this.placed = false;
  }

  follow(target: Follow, dt: number): void {
    const spot = chaseSpot(target);
    if (!this.placed) {
      this.base.copy(spot.eye);
      this.look.copy(spot.look);
      this.placed = true;
    } else {
      this.base.lerp(spot.eye, smoothing(EYE_RATE, dt));
      this.look.lerp(spot.look, smoothing(LOOK_RATE, dt));
    }
    const f = forwardOf(target.heading);
    const shake = this.push.step(0, dt);
    this.clock += dt;
    const q = this.quakeStrength;
    const t = this.clock;
    const jx = (Math.sin(t * 23.3) * 0.6 + Math.sin(t * 37.1 + 1.3) * 0.4) * 0.32 * q;
    const jy = (Math.sin(t * 29.7 + 0.4) * 0.6 + Math.sin(t * 43.9) * 0.4) * 0.18 * q;
    const jz = (Math.sin(t * 19.1 + 2.1) * 0.6 + Math.sin(t * 31.3 + 0.7) * 0.4) * 0.32 * q;
    this.camera.position.set(this.base.x - f.x * shake + jx, this.base.y + jy, this.base.z - f.z * shake + jz);
    this.camera.lookAt(this.look.x + jx * 0.4, this.look.y + jy * 0.4, this.look.z + jz * 0.4);
    this.camera.rotateZ((Math.sin(t * 17.3) * 0.6 + Math.sin(t * 27.9 + 0.9) * 0.4) * 0.025 * q);
    this.setFov(60 + Math.min(Math.abs(target.speed), 22) * 0.1 + shake * 2, dt);
  }

  kick(shift: "up" | "down"): void {
    // Softer than a jolt: the body moves back a little on an upshift, forward a little on a downshift.
    this.push.velocity += shift === "up" ? 1.7 : -0.8;
  }

  private setFov(target: number, dt: number, far = this.view): void {
    this.fov += (target - this.fov) * smoothing(6, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01 || this.camera.far !== far) {
      this.camera.far = far;
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  showroom(target: Follow, angle: number, dt: number): void {
    const eye = new THREE.Vector3(target.x + Math.sin(angle) * 3.4, 1.45, target.z + Math.cos(angle) * 3.4);
    this.base.lerp(eye, smoothing(4, dt));
    this.camera.position.copy(this.base);
    this.look.lerp(new THREE.Vector3(target.x, 0.75, target.z), smoothing(6, dt));
    this.camera.lookAt(this.look);
    this.setFov(50, dt);
  }

  overview(centre: { x: number; z: number }, size: number, dt: number): void {
    const eye = new THREE.Vector3(centre.x + size * 0.1, size * 0.72, centre.z + size * 0.62);
    this.base.lerp(eye, smoothing(3, dt));
    this.camera.position.copy(this.base);
    this.look.lerp(new THREE.Vector3(centre.x, 0, centre.z), smoothing(3, dt));
    this.camera.lookAt(this.look);
    this.setFov(60, dt, 1600);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
