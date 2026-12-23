import * as THREE from "three";
import { BikeModel } from "./bike.ts";
import { ChaseCamera } from "./camera.ts";
import { CarLayer } from "./cars.ts";
import { buildCity, groundHeight, type CityParts } from "./city.ts";
import { Effects } from "./effects.ts";
import { Gearbox, type Shift } from "./gearbox.ts";
import { buildBoundary } from "./boundary.ts";
import { markerLook, TargetMarker } from "./target-marker.ts";
import { ObstacleLayer } from "./obstacles.ts";
import { forwardOf } from "./pose.ts";
import type { CityPlan, ScenePlayer, SceneQuake, SceneState } from "./types.ts";

const SKY = "#bfe3ff";

export type CameraMode = "chase" | "overview" | "showroom";

export function quakeShake(quake: SceneQuake | null, x: number, z: number): number {
  if (!quake || quake.radius <= 0) return 0;
  const near = 1.25 - Math.hypot(x - quake.x, z - quake.z) / quake.radius;
  return Math.max(0, Math.min(1, quake.magnitude / 10)) * Math.max(0, Math.min(1, near));
}

const QUALITY_DESKTOP = [2, 1.5, 1.25, 1];
const QUALITY_PHONE = [2.5, 2, 1.75, 1.5, 1.25, 1];

export class CityScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly city: CityParts;
  readonly view: ChaseCamera;
  private readonly cars = new CarLayer();
  private readonly bikes = new Map<number, BikeModel>();
  private readonly fx = new Effects();
  readonly obstacles: ObstacleLayer;
  private readonly trails = new Map<number, { rx: number; rz: number; speed: number; dust: number; smoke: number }>();
  private readonly sun: THREE.DirectionalLight;
  private readonly size: number;
  private readonly groundAt: (x: number, z: number) => number;
  private demoDeliveryRing?: THREE.Mesh;
  private readonly marker = new TargetMarker();
  private teamColor = "#3498db";
  private readonly fog = new THREE.Fog(SKY, 160, 520);
  cameraMode: CameraMode = "chase";
  topSpeed = 35;
  readonly gearbox = new Gearbox();
  onShift: ((shift: Shift, gear: number) => void) | null = null;
  onCrash: ((strength: number) => void) | null = null;
  onSplash: ((strength: number) => void) | null = null;
  private wasFallen = false;
  private wasWet = false;
  private splashClock = 0;
  private selfSpeed = 0;
  skid = 0;
  private orbit = 0;
  private clock = 0;
  private readonly lowPower: boolean;
  private width = 0;
  private height = 0;
  private step = 0;
  private slow = 0;
  private fast = 0;
  private frameTime = 1 / 60;
  targetFps = 60;

  constructor(canvas: HTMLCanvasElement, plan: CityPlan, lowPower = false) {
    this.lowPower = lowPower;
    this.size = plan.world.size_m;
    this.groundAt = groundHeight(plan);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = this.fog;
    this.scene.add(new THREE.HemisphereLight("#dff1ff", "#6d8a4e", 1.6));

    this.sun = new THREE.DirectionalLight("#fff4e0", 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.lowPower ? 1024 : 2048, this.lowPower ? 1024 : 2048);
    const s = this.sun.shadow.camera;
    s.left = -70;
    s.right = 70;
    s.top = 70;
    s.bottom = -70;
    s.near = 1;
    s.far = 300;
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun, this.sun.target);

    this.city = buildCity(plan);
    this.obstacles = new ObstacleLayer(plan);
    this.scene.add(this.city.group, this.cars.group, this.fx.group, this.obstacles.group, buildBoundary(this.size), this.marker.group);
    this.view = new ChaseCamera(canvas.clientWidth / Math.max(1, canvas.clientHeight));
  }

  get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  private applyRatio(): void {
    const ladder = this.lowPower ? QUALITY_PHONE : QUALITY_DESKTOP;
    const ratio = Math.min(window.devicePixelRatio || 1, ladder[Math.min(this.step, ladder.length - 1)]);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    if (this.width > 0 && this.height > 0) this.renderer.setSize(this.width, this.height, false);
  }

  private adaptQuality(dt: number): void {
    if (dt <= 0 || dt > 0.25) return;
    this.frameTime += (dt - this.frameTime) * 0.05;
    const fps = 1 / this.frameTime;
    const ladder = this.lowPower ? QUALITY_PHONE : QUALITY_DESKTOP;
    if (fps < this.targetFps * 0.8) {
      this.slow += dt;
      this.fast = 0;
      if (this.slow > 1.5 && this.step < ladder.length - 1) {
        this.step++;
        this.slow = 0;
        this.applyRatio();
      }
    } else if (fps > this.targetFps * 0.95) {
      this.fast += dt;
      this.slow = 0;
      if (this.fast > 6 && this.step > 0) {
        this.step--;
        this.fast = 0;
        this.applyRatio();
      }
    }
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.width = width;
    this.height = height;
    this.applyRatio();
    this.renderer.setSize(width, height, false);
    this.view.resize(width / Math.max(1, height));
  }

  update(state: SceneState, dt: number): void {
    this.adaptQuality(dt);
    const seen = new Set<number>();
    for (const p of state.players) {
      seen.add(p.id);
      let bike = this.bikes.get(p.id);
      if (!bike || bike.team !== p.team || bike.tone !== p.tone) {
        if (bike) this.drop(p.id);
        bike = new BikeModel(p.team, p.tone);
        this.bikes.set(p.id, bike);
        this.scene.add(bike.root);
      }
      bike.update(p, dt, this.groundAt(p.x, p.z), quakeShake(state.quake ?? null, p.x, p.z));
      this.emit(p, dt);
    }
    for (const id of [...this.bikes.keys()]) if (!seen.has(id)) this.drop(id);
    this.cars.update(state.cars);
    this.obstacles.update(state.obstacles ?? []);
    this.clock += dt;
    this.city.props.update(this.clock);
    this.fx.update(dt);
    this.marker.update(this.clock);

    const self = state.players.find((p) => p.id === state.self);
    if (self && dt > 0) this.shiftGears(self, dt);
    this.view.quakeStrength = self ? quakeShake(state.quake ?? null, self.x, self.z) : 0;
    this.scene.fog = this.cameraMode === "chase" ? this.fog : null;
    const focus = self ?? { x: this.size / 2, z: this.size / 2 };
    this.orbit += dt * 0.45;
    if (self && this.cameraMode === "chase") this.view.follow(self, dt);
    else if (self && this.cameraMode === "showroom") this.view.showroom(self, this.orbit, dt);
    else this.view.overview({ x: this.size / 2, z: this.size / 2 }, this.size, dt);

    this.sun.position.set(focus.x - 60, 120, focus.z + 40);
    this.sun.target.position.set(focus.x, 0, focus.z);
  }

  render(): void {
    this.renderer.render(this.scene, this.view.camera);
  }

  /**
   * The place the compass points to, as a blinking ring with a beam of light: the delivery point while the player
   * carries a package, the store while not. `null` hides it.
   */
  setTarget(target: { x: number; z: number } | null, hasPackage: boolean, teamColor?: string): void {
    if (teamColor) this.teamColor = teamColor;
    this.marker.set(target, target ? this.groundAt(target.x, target.z) : 0, markerLook(hasPackage, this.teamColor));
  }

  setDemoDeliveryTarget(target: { x: number; z: number } | null): void {
    if (!target) {
      if (this.demoDeliveryRing) this.demoDeliveryRing.visible = false;
      return;
    }
    if (!this.demoDeliveryRing) {
      this.demoDeliveryRing = new THREE.Mesh(
        new THREE.RingGeometry(3.6, 4, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#ffc054' }),
      );
      this.scene.add(this.demoDeliveryRing);
    }
    this.demoDeliveryRing.visible = true;
    this.demoDeliveryRing.position.set(target.x, this.groundAt(target.x, target.z) + 0.24, target.z);
  }

  private shiftGears(self: ScenePlayer, dt: number): void {
    const accel = (self.speed - this.selfSpeed) / dt;
    if (self.fallen && !this.wasFallen) this.onCrash?.(Math.min(1, Math.abs(this.selfSpeed) / 12));
    this.wasFallen = self.fallen;
    const speed = Math.abs(self.speed);
    const wet = !self.fallen && speed > 1.5 && this.obstacles.inPuddle(self.x, self.z);
    this.splashClock -= dt;
    if (wet && (!this.wasWet || this.splashClock <= 0)) {
      this.onSplash?.(Math.min(1, speed / 14) * (this.wasWet ? 0.7 : 1));
      this.splashClock = 0.42 - Math.min(0.2, speed * 0.012);
    }
    this.wasWet = wet;
    this.selfSpeed = self.speed;
    const moving = Math.abs(self.speed) > 2.5 && !self.fallen;
    const braking = moving ? Math.max(0, Math.min(1, (-accel - 4.5) / 5)) : 0;
    const sliding = moving && self.sliding ? Math.min(1, 0.45 + Math.abs(self.speed) / 30) : 0;
    const want = Math.max(braking, sliding);
    this.skid += (want - this.skid) * (1 - Math.exp(-(want > this.skid ? 18 : 6) * dt));
    const shift = this.gearbox.update(self.fallen ? 0 : self.speed, self.fallen ? 0 : accel, this.topSpeed, dt);
    if (!shift) return;
    if (self.fallen) {
      this.onShift?.(shift, this.gearbox.gear);
      return;
    }
    this.bikes.get(self.id)?.kick(shift);
    if (this.cameraMode === "chase") this.view.kick(shift);
    if (shift === "up") {
      const f = forwardOf(self.heading);
      for (let i = 0; i < 3; i++) this.fx.puff(self.x - f.x * 1.2 + f.z * 0.2, 0.5, self.z - f.z * 1.2 - f.x * 0.2, 0.16, 0.8, 1.3);
    }
    this.onShift?.(shift, this.gearbox.gear);
  }

  get quakeLevel(): number {
    return this.view.quakeStrength;
  }

  private emit(p: ScenePlayer, dt: number): void {
    const f = forwardOf(p.heading);
    const rx = p.x - f.x * 0.72;
    const rz = p.z - f.z * 0.72;
    const t = this.trails.get(p.id) ?? { rx, rz, speed: p.speed, dust: 0, smoke: 0 };
    const accel = (p.speed - t.speed) / Math.max(dt, 1e-4);
    const hardBrake = accel < -6 && p.speed > 2.5;
    if (!p.fallen && (p.sliding || hardBrake)) this.fx.skid(t.rx, t.rz, rx, rz);
    t.dust += dt;
    if (!p.fallen && p.sliding && t.dust > 0.045) {
      t.dust = 0;
      this.fx.puff(rx, 0.25, rz, 0.55, 2.2, 1.1);
    }
    t.smoke += dt;
    if (!p.fallen && accel > 1.5 && Math.abs(p.speed) < 7 && t.smoke > 0.12) {
      t.smoke = 0;
      this.fx.puff(rx + f.z * 0.18 - f.x * 0.5, 0.5, rz - f.x * 0.18 - f.z * 0.5, 0.13, 0.5, 1.6);
    }
    t.rx = rx;
    t.rz = rz;
    t.speed = p.speed;
    this.trails.set(p.id, t);
  }

  private drop(id: number): void {
    this.trails.delete(id);
    const bike = this.bikes.get(id);
    if (!bike) return;
    this.scene.remove(bike.root);
    bike.dispose();
    this.bikes.delete(id);
  }
}
