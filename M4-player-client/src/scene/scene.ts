import * as THREE from "three";
import { BikeModel } from "./bike.ts";
import { ChaseCamera } from "./camera.ts";
import { CarLayer } from "./cars.ts";
import { buildCity, groundHeight, showDetail, type CityParts } from "./city.ts";
import { showGates } from "./depot-gates.ts";
import { Effects } from "./effects.ts";
import { Gearbox, type Shift } from "./gearbox.ts";
import { GroundShadows } from "./ground-shadows.ts";
import { markerLook, TargetMarker } from "./target-marker.ts";
import { ObstacleLayer } from "./obstacles.ts";
import { OrderLayer } from "./orders.ts";
import { ViewTest } from "./pool.ts";
import { forwardOf, yawOf } from "./pose.ts";
import { AutoQuality, QUALITY, type QualityChoice, type QualityLevel, type QualityProfile } from "./quality.ts";
import type { CityPlan, ScenePlayer, SceneQuake, SceneState } from "./types.ts";

const SKY = "#bfe3ff";

export type CameraMode = "chase" | "overview" | "showroom";

/** How much of the shaking is left at the edge of the area. Past the edge it fades out over a quarter of the radius. */
const SHAKE_AT_EDGE = 0.7;

/** How hard the earthquake shakes at a place, 0–1. Everybody inside the area feels it clearly, near the centre the most. */
export function quakeShake(quake: SceneQuake | null, x: number, z: number): number {
  if (!quake || quake.radius <= 0) return 0;
  const away = Math.hypot(x - quake.x, z - quake.z) / quake.radius;
  const near = away <= 1 ? 1 - (1 - SHAKE_AT_EDGE) * away : SHAKE_AT_EDGE * Math.max(0, 1 - (away - 1) / 0.25);
  return Math.max(0, Math.min(1, quake.magnitude / 10)) * near;
}

const NONE: readonly [] = [];
/** From the player to the sun. Its height and direction never change, so `SHADOW_SLOPE` fits it. */
const SUN = new THREE.Vector3(-60, 120, 40);
/** Half of the square around the player that the shadow map covers, metres. */
const SHADOW_HALF_M = 75;
/** The shadows reach further ahead than behind: the middle of the map is this far in front of the player. */
const SHADOW_AHEAD_M = 25;
/** A still shadow map is drawn again when its middle is this far off. */
const SHADOW_STEP_M = 14;
/** From here on another motorcycle is drawn with its simple shape, metres. */
const FAR_BIKE_M = 38;
/** Motorcycles further away than this are too small to see and are not drawn, as a part of the view. */
const BIKE_VIEW = 0.8;

export class CityScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly city: CityParts;
  readonly view: ChaseCamera;
  private readonly cars = new CarLayer();
  private readonly bikes = new Map<number, BikeModel>();
  private readonly fx = new Effects();
  readonly obstacles: ObstacleLayer;
  readonly orders: OrderLayer;
  private readonly trails = new Map<number, { rx: number; rz: number; speed: number; dust: number; smoke: number; spray: number }>();
  private readonly sun: THREE.DirectionalLight;
  private readonly size: number;
  private readonly groundAt: (x: number, z: number) => number;
  private demoDeliveryRing?: THREE.Mesh;
  private readonly marker = new TargetMarker();
  private teamColor = "#3498db";
  private readonly fog = new THREE.Fog(SKY, 1, 2);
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
  private readonly auto: AutoQuality;
  private choice: QualityChoice = "auto";
  private profile: QualityProfile = QUALITY.high;
  private levelNow: QualityLevel = "high";
  private readonly spots = new GroundShadows();
  private readonly inView = new ViewTest();
  private readonly seenAt = new Map<number, number>();
  private frame = 0;
  private shadowsStale = true;
  private readonly shadowAt = new THREE.Vector3(Infinity, 0, 0);
  private readonly sunRight = new THREE.Vector3();
  private readonly sunUp = new THREE.Vector3();
  private readonly sunDir = SUN.clone().normalize();
  private width = 0;
  private height = 0;
  /** The limit of frames of the admin; null: none. */
  fpsLimit: number | null = null;
  /** Called when the level that is drawn changes, also when "auto" changes it. */
  onQuality: ((choice: QualityChoice, level: QualityLevel) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, plan: CityPlan, lowPower = false) {
    this.auto = new AutoQuality(lowPower);
    this.size = plan.world.size_m;
    this.groundAt = groundHeight(plan);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: lowPower ? "default" : "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = this.fog;
    this.scene.add(new THREE.HemisphereLight("#dff1ff", "#6d8a4e", 1.6));

    this.sun = new THREE.DirectionalLight("#fff4e0", 2.6);
    this.sun.castShadow = true;
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -SHADOW_HALF_M;
    s.right = s.top = SHADOW_HALF_M;
    s.near = 1;
    s.far = 300;
    this.sunRight.crossVectors(new THREE.Vector3(0, 1, 0), this.sunDir).normalize();
    this.sunUp.crossVectors(this.sunDir, this.sunRight);
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun, this.sun.target);

    this.city = buildCity(plan);
    this.obstacles = new ObstacleLayer(plan);
    this.orders = new OrderLayer(plan, this.groundAt);
    this.scene.add(this.city.group, this.cars.group, this.fx.group, this.obstacles.group, this.orders.blocks.mesh, this.marker.group, this.spots.mesh);
    this.view = new ChaseCamera(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    this.applyQuality();
  }

  get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  /** What the player picked and what is drawn now ("auto" changes the level by itself). */
  get quality(): { choice: QualityChoice; level: QualityLevel } {
    return { choice: this.choice, level: this.levelNow };
  }

  setQuality(choice: QualityChoice): void {
    this.choice = choice;
    this.applyQuality();
  }

  private applyQuality(): void {
    const level = this.choice === "auto" ? this.auto.step.level : this.choice;
    const profile = (this.profile = QUALITY[level]);
    this.levelNow = level;
    this.applyRatio();

    const shadow = this.sun.shadow;
    this.sun.castShadow = profile.shadows !== "none";
    if (shadow.mapSize.x !== profile.shadowSize) {
      shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
    const live = profile.shadows === "live";
    this.renderer.shadowMap.autoUpdate = live;
    this.shadowsStale = true;
    this.cars.castShadows(live);
    this.orders.castShadows(live);
    for (const bike of this.bikes.values()) bike.castShadows(live);

    this.fog.near = profile.view * 0.32;
    this.fog.far = profile.view;
    this.view.view = profile.view;
    this.onQuality?.(this.choice, level);
  }

  private applyRatio(): void {
    const most = this.choice === "auto" ? this.auto.step.ratio : this.profile.ratio;
    const ratio = Math.min(window.devicePixelRatio || 1, most);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    if (this.width > 0 && this.height > 0) this.renderer.setSize(this.width, this.height, false);
  }

  /** The sun follows the player. The map moves in whole pixels of itself, so the edges of the shadows do not crawl. */
  private moveSun(focus: { x: number; z: number; heading?: number }): void {
    const f = focus.heading === undefined ? { x: 0, z: 0 } : forwardOf(focus.heading);
    const x = focus.x + f.x * SHADOW_AHEAD_M;
    const z = focus.z + f.z * SHADOW_AHEAD_M;
    const still = this.profile.shadows !== "live";
    if (still && !this.shadowsStale && Math.hypot(x - this.shadowAt.x, z - this.shadowAt.z) < SHADOW_STEP_M) return;
    this.shadowsStale = false;
    this.shadowAt.set(x, 0, z);
    const pixel = (2 * SHADOW_HALF_M) / this.profile.shadowSize;
    const snap = (axis: THREE.Vector3) => {
      const v = this.shadowAt.dot(axis);
      return Math.round(v / pixel) * pixel - v;
    };
    const right = snap(this.sunRight);
    const up = snap(this.sunUp);
    this.sun.target.position.copy(this.shadowAt).addScaledVector(this.sunRight, right).addScaledVector(this.sunUp, up);
    this.sun.position.copy(this.sun.target.position).add(SUN);
    if (still) this.renderer.shadowMap.needsUpdate = this.profile.shadows === "still";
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
    if (this.choice === "auto" && this.auto.frame(dt, this.fpsLimit)) this.applyQuality();
    const self = state.players.find((p) => p.id === state.self);
    const seeBikes = this.cameraMode === "overview" || !self ? Infinity : this.profile.view * BIKE_VIEW;
    this.frame++;
    this.spots.begin();
    for (const p of state.players) {
      let bike = this.bikes.get(p.id);
      if (!bike || bike.team !== p.team || bike.tone !== p.tone) {
        if (bike) this.drop(p.id);
        bike = new BikeModel(p.team, p.tone);
        this.bikes.set(p.id, bike);
        bike.castShadows(this.profile.shadows === "live");
        this.scene.add(bike.root);
      }
      this.seenAt.set(p.id, this.frame);
      const away = !self || p === self ? 0 : Math.hypot(p.x - self.x, p.z - self.z);
      bike.root.visible = !self || p === self || away < seeBikes;
      bike.setFar(away > FAR_BIKE_M);
      bike.update(p, dt, this.groundAt(p.x, p.z), quakeShake(state.quake ?? null, p.x, p.z));
      this.emit(p, dt);
      if (bike.root.visible) this.spots.add(p.x, this.groundAt(p.x, p.z), p.z, yawOf(p.heading), 2.3, p.fallen ? 2 : 1.15, p.fallen ? 0.3 : 0.5);
    }
    for (const id of this.bikes.keys()) if (this.seenAt.get(id) !== this.frame) this.drop(id);
    if (this.obstacles.update(state.obstacles ?? NONE)) this.shadowsStale = true;
    this.clock += dt;
    this.fx.update(dt);
    this.marker.update(this.clock);

    if (self && dt > 0) this.shiftGears(self, dt);
    this.view.quakeStrength = self ? quakeShake(state.quake ?? null, self.x, self.z) : 0;
    this.scene.fog = this.cameraMode === "chase" ? this.fog : null;
    const focus = self ?? { x: this.size / 2, z: this.size / 2 };
    this.orbit += dt * 0.45;
    if (self && this.cameraMode === "chase") this.view.follow(self, dt);
    else if (self && this.cameraMode === "showroom") this.view.showroom(self, this.orbit, dt);
    else this.view.overview({ x: this.size / 2, z: this.size / 2 }, this.size, dt);

    this.moveSun(focus);

    // What is too far away to see is not drawn; the test of the view needs the camera of this frame.
    const all = this.cameraMode === "overview" || !self;
    const range = all ? Infinity : this.profile.detail;
    showDetail(this.city.details, focus.x, focus.z, range);
    showGates(this.city.gates, self?.team);
    this.city.props.update(this.clock, focus.x, focus.z, range);
    this.inView.from(this.view.camera);
    // With live shadows a car behind the camera can throw its shadow into the view.
    this.cars.update(state.cars, this.profile.shadows === "live" ? undefined : this.inView, this.spots);
    this.orders.update(state.orders ?? NONE, state.waiting ?? NONE, this.bikes, dt, focus, range, this.profile.shadows === "live" ? undefined : this.inView, this.spots);
    this.spots.end();
    if (this.profile.shadows === "live") this.spots.mesh.visible = false;
  }

  /**
   * Draws everything once before the game starts: the graphics chip gets all shapes and all materials now, and not
   * in the moment when the first puddle, smoke or shadow comes into view, which stops the picture for 0.1 s.
   */
  warmUp(): void {
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    const counts: [THREE.InstancedMesh, number][] = [];
    const extra = new BikeModel(0, 0);
    extra.setFar(true);
    extra.openBox(1);
    extra.root.traverse((o) => (o.visible = true));
    this.scene.add(extra.root);
    this.scene.traverse((o) => {
      if (!o.visible) hidden.push(o);
      if (o.frustumCulled) culled.push(o);
      o.visible = true;
      o.frustumCulled = false;
      if (o instanceof THREE.InstancedMesh && o.count === 0) {
        counts.push([o, 0]);
        o.count = 1;
      }
    });
    this.view.overview({ x: this.size / 2, z: this.size / 2 }, this.size, 1);
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.view.camera);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const [mesh, count] of counts) mesh.count = count;
    this.scene.remove(extra.root);
    extra.dispose();
    this.view.restart();
    this.shadowsStale = true;
  }

  /** The game screen goes away: forget its orders. */
  clearOrders(): void {
    this.orders.clear(this.bikes);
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
    const t = this.trails.get(p.id) ?? { rx, rz, speed: p.speed, dust: 0, smoke: 0, spray: 0 };
    const accel = (p.speed - t.speed) / Math.max(dt, 1e-4);
    const hardBrake = accel < -6 && p.speed > 2.5;
    // On water there is spray instead of smoke and black marks.
    const wet = !p.fallen && this.obstacles.inPuddle(rx, rz);
    if (!p.fallen && !wet && (p.sliding || hardBrake)) this.fx.skid(t.rx, t.rz, rx, rz);
    t.dust += dt;
    if (!p.fallen && !wet && p.sliding && t.dust > 0.045) {
      t.dust = 0;
      this.fx.puff(rx, 0.25, rz, 0.55, 2.2, 1.1);
    }
    t.spray += dt;
    if (wet && Math.abs(p.speed) > 3 && t.spray > 0.035) {
      t.spray = 0;
      // Water thrown up by the back wheel, to both sides.
      const size = 0.09 + Math.min(0.1, Math.abs(p.speed) * 0.004) + (p.sliding ? 0.05 : 0);
      for (const side of [-1, 1]) this.fx.puff(rx + f.z * 0.25 * side, 0.1, rz - f.x * 0.25 * side, size, 5, 2.8);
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
    this.seenAt.delete(id);
    const bike = this.bikes.get(id);
    if (!bike) return;
    this.scene.remove(bike.root);
    bike.dispose();
    this.bikes.delete(id);
  }
}
