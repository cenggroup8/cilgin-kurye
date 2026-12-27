import * as THREE from "three";
import { damp, dampAngle, Spring, wrapAngle } from "./motion.ts";
import { playerColor, yawOf } from "./pose.ts";
import { buildScooter, FRONT_AXLE, HIPS, NECK, REAR_AXLE, STEER_HEAD, WHEEL_R, WHEELBASE, type ScooterGeometry } from "./scooter.ts";
import { BOX, boxShapes, scooterTemplate, TEAM_PAINT } from "./scooter-model.ts";
import { boxLogos, LOGO_MATERIAL } from "./team-logos.ts";
import type { ScenePlayer } from "./types.ts";

const FALLEN_ROLL = 1.36;
const LEAN_SHARE = 0.55;
const LEAN_MAX = 0.42;
const TAIL_OFF = new THREE.Color("#6e1010");
const TAIL_ON = new THREE.Color("#ff3b30");

const LIT = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
const shapes = new Map<string, ScooterGeometry>();
const paints = new Map<string, THREE.Material>();

function paintFor(color: string, base: THREE.Material): THREE.Material {
  let m = paints.get(color);
  if (!m) {
    m = base.clone();
    if (m instanceof THREE.MeshStandardMaterial) m.color.set(color);
    paints.set(color, m);
  }
  return m;
}

function scooterFor(color: string): ScooterGeometry {
  let g = shapes.get(color);
  if (!g) {
    g = buildScooter(color);
    shapes.set(color, g);
  }
  return g;
}

export function shownLean(lean: number): number {
  return Math.max(-LEAN_MAX, Math.min(LEAN_MAX, lean * LEAN_SHARE));
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = shadow;
  return m;
}

/** A motorcycle with its rider in 60 triangles and one draw call, for the ones far away. Shared by all of one colour. */
const farShapes = new Map<string, THREE.BufferGeometry>();
function farShape(color: string): THREE.BufferGeometry {
  let g = farShapes.get(color);
  if (g) return g;
  const parts: [number, number, number, number, number, number, string][] = [
    // width, height, length, x, y, z, colour: the front is -z
    [0.14, 0.52, 1.75, 0, 0.28, 0, "#1c1e22"],
    [0.36, 0.42, 1.1, 0, 0.6, 0.1, color],
    [0.4, 0.58, 0.34, 0, 1.12, -0.05, color],
    [0.28, 0.3, 0.3, 0, 1.55, -0.1, "#e9e6dc"],
    [0.5, 0.46, 0.46, 0, 1.0, 0.55, "#24272d"],
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  for (const [w, h, l, x, y, z, paint] of parts) {
    const box = new THREE.BoxGeometry(w, h, l).translate(x, y, z).toNonIndexed();
    pos.push(...box.getAttribute("position").array);
    nor.push(...box.getAttribute("normal").array);
    c.set(paint);
    for (let i = 0; i < box.getAttribute("position").count; i++) col.push(c.r, c.g, c.b);
  }
  g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  farShapes.set(color, g);
  return g;
}
const FAR_PAINT = new THREE.MeshLambertMaterial({ vertexColors: true });

/** How far the lid opens, radians. */
const LID_OPEN = 1.9;

/** What is seen of the box only while it is open: the bottom inside, and the lower side of the lid. 2 triangles each. */
const inside = new THREE.PlaneGeometry(BOX.half * 1.9, (BOX.back - BOX.front) * 0.95);
const INSIDE = inside.clone().rotateX(-Math.PI / 2);
const UNDER_LID = inside.clone().rotateX(Math.PI / 2).translate(0, 0.004, (BOX.back - BOX.front) / 2);
const INSIDE_PAINT = new THREE.MeshLambertMaterial({ color: "#2b2f36" });
const UNDER_LID_PAINT = new THREE.MeshLambertMaterial({ color: "#aab2ba", emissive: "#2c3036" });

export class BikeModel {
  readonly root = new THREE.Group();
  readonly team: number;
  readonly tone: number;
  readonly fromFile: boolean;
  body!: THREE.Object3D;
  private chassis!: THREE.Object3D;
  private fork!: THREE.Object3D;
  private rider!: THREE.Object3D;
  private head!: THREE.Object3D;
  private front!: THREE.Object3D;
  private rear!: THREE.Object3D;
  private tail!: THREE.Material;

  private readonly roll = new Spring(0, 2.4, 0.72);
  private readonly pitch = new Spring(0, 2.1, 0.42);
  private readonly steer = new Spring(0, 3.2, 0.85);
  private readonly nod = new Spring(0, 2.2, 0.6);
  private yaw = 0;
  private spin = 0;
  private lastSpeed = 0;
  private accel = 0;
  private yawRate = 0;
  private lastHeading = 0;
  private fallSide = 1;
  private braking = 0;
  private started = false;
  private ground = 0;
  private shadows: boolean | null = null;
  private near!: THREE.Object3D;
  private simple: THREE.Mesh | null = null;
  private readonly color: string;
  /** The part of the model that has the box, and what takes its place while the lid is open. Made at the first use. */
  private boxMesh: THREE.Mesh | null = null;
  private lid: THREE.Group | null = null;
  private bottom: THREE.Mesh | null = null;
  /** 0 to 1: the rider looks back at the box. */
  private glance = 0;

  constructor(team: number, tone = 0) {
    this.team = team;
    this.tone = tone;
    this.root.name = "bike";
    const color = (this.color = playerColor(team, tone));
    const model = scooterTemplate();
    this.fromFile = model !== null;
    if (model) this.useModel(model, color);
    else this.buildParts(color);
    this.near = this.root.children[0]!;
  }

  private useModel(model: THREE.Object3D, color: string): void {
    const copy = model.clone(true);
    copy.position.set(0, 0, 0);
    copy.rotation.set(0, 0, 0);
    this.root.add(copy);
    const node = (name: string) => copy.getObjectByName(name)!;
    this.body = node("Body");
    this.chassis = node("Chassis");
    this.fork = node("Fork");
    this.rider = node("Rider");
    this.head = node("Head");
    this.front = node("FrontWheel");
    this.rear = node("RearWheel");
    copy.traverse((o) => {
      if (o instanceof THREE.Mesh && !Array.isArray(o.material) && o.material.name === TEAM_PAINT) o.material = paintFor(color, o.material);
    });
    const shapes = boxShapes();
    copy.traverse((o) => {
      if (shapes && o instanceof THREE.Mesh && o.geometry === shapes.whole) this.boxMesh = o;
    });
    const logos = mesh(boxLogos(this.team), LOGO_MATERIAL, false);
    logos.name = "BoxLogos";
    this.chassis.add(logos);
    const tailNode = node("TailLight");
    const tailMesh = (tailNode instanceof THREE.Mesh ? tailNode : tailNode.getObjectByProperty("isMesh", true)) as THREE.Mesh | undefined;
    this.tail = tailMesh ? (tailMesh.material as THREE.Material).clone() : new THREE.MeshBasicMaterial();
    if (tailMesh) tailMesh.material = this.tail;
  }

  private buildParts(color: string): void {
    const g = scooterFor(color);
    const body = new THREE.Group();
    const chassis = new THREE.Group();
    const fork = new THREE.Group();
    const rider = new THREE.Group();
    const head = new THREE.Group();
    this.body = body;
    this.chassis = chassis;
    this.fork = fork;
    this.rider = rider;
    this.head = head;
    this.tail = new THREE.MeshBasicMaterial({ color: TAIL_OFF.clone() });
    this.root.add(body);
    body.add(chassis);
    chassis.position.copy(REAR_AXLE);

    this.rear = mesh(g.rearWheel, LIT);
    chassis.add(mesh(g.frame, LIT), mesh(g.frameLights, GLOW, false), mesh(g.tail, this.tail, false), this.rear);

    fork.position.copy(STEER_HEAD).sub(REAR_AXLE);
    this.front = mesh(g.frontWheel, LIT);
    this.front.position.copy(FRONT_AXLE).sub(STEER_HEAD);
    fork.add(mesh(g.fork, LIT), mesh(g.forkLights, GLOW, false), this.front);
    chassis.add(fork);

    rider.position.copy(HIPS).sub(REAR_AXLE);
    head.position.copy(NECK).sub(HIPS);
    head.add(mesh(g.head, LIT));
    rider.add(mesh(g.rider, LIT), head);
    chassis.add(rider);
  }

  /** Time of the earthquake shaking, for its wobble. */
  private shakeTime = 0;

  /**
   * `shake` 0–1: the earthquake around this motorcycle (`quakeShake`). The motorcycle and the rider
   * wobble while it shakes; the fall itself comes from the server near the end of the earthquake.
   */
  update(p: ScenePlayer, dt: number, ground = 0, shake = 0): void {
    const yaw = yawOf(p.heading);
    if (!this.started) {
      this.started = true;
      this.yaw = yaw;
      this.lastHeading = yaw;
      this.lastSpeed = p.speed;
      this.roll.snap(p.fallen ? FALLEN_ROLL : -shownLean(p.lean));
      this.ground = ground;
    }
    const step = Math.max(dt, 1e-4);

    this.ground = damp(this.ground, ground, 25, dt);
    this.root.position.set(p.x, this.ground, p.z);
    this.yaw = dampAngle(this.yaw, yaw, 30, dt);
    this.root.rotation.y = this.yaw;

    const rate = wrapAngle(yaw - this.lastHeading) / step;
    this.lastHeading = yaw;
    this.yawRate = damp(this.yawRate, rate, 10, dt);
    this.accel = damp(this.accel, (p.speed - this.lastSpeed) / step, 8, dt);
    this.lastSpeed = p.speed;

    if (p.fallen) {
      if (Math.abs(this.roll.value) < 0.4) this.fallSide = this.roll.value >= 0 ? 1 : -1;
      this.roll.step(this.fallSide * FALLEN_ROLL, dt);
      this.pitch.step(0, dt);
      this.steer.step(0, dt);
    } else {
      this.roll.step(-shownLean(p.lean), dt);
      const speed = Math.abs(p.speed);
      const wheelAngle = speed > 0.3 ? Math.atan((this.yawRate * WHEELBASE) / speed) : 0;
      this.steer.step(Math.max(-0.6, Math.min(0.6, wheelAngle * 1.7 * Math.sign(p.speed || 1))), dt);
      this.pitch.step(Math.max(-0.07, Math.min(0.05, this.accel * 0.01)), dt);
      this.spin += (p.speed / WHEEL_R) * dt;
    }
    this.nod.step(0, dt);

    // Earthquake: a quick, uneven wobble side to side and a little up and down (two sines, so it never looks regular).
    const quake = p.fallen ? 0 : Math.max(0, Math.min(1, shake));
    this.shakeTime = quake > 0 ? this.shakeTime + dt : 0;
    const t = this.shakeTime;
    const wobble = quake * (0.6 * Math.sin(t * 17) + 0.4 * Math.sin(t * 29 + 1.3));
    const bounce = quake * Math.abs(Math.sin(t * 23 + 0.7)) * 0.07;

    this.body.rotation.z = this.roll.value + wobble * 0.2;
    this.body.position.y = Math.min(1, Math.abs(this.roll.value) / FALLEN_ROLL) * 0.26 + bounce;
    this.root.rotation.y = this.yaw + wobble * 0.05;
    this.chassis.rotation.x = this.pitch.value;
    this.fork.rotation.y = this.steer.value;
    this.front.rotation.x = -this.spin;
    this.rear.rotation.x = -this.spin;

    const fast = Math.min(1, Math.abs(p.speed) / 14);
    const surge = Math.max(-0.14, Math.min(0.1, this.accel * 0.025));
    const look = Math.max(-0.7, Math.min(0.7, this.steer.value * 0.9 + this.yawRate * 0.25));
    this.rider.rotation.set(-fast * 0.3 + surge - this.nod.value * 0.12 + bounce, this.steer.value * 0.35, this.roll.value * 0.3 - wobble * 0.35);
    this.head.rotation.set(fast * 0.22 - surge * 0.5 + this.nod.value * 0.06, look, -this.roll.value * 0.35);
    if (this.glance > 0) {
      const back = this.glance * this.glance * (3 - 2 * this.glance);
      this.rider.rotation.y += back * 0.45;
      this.head.rotation.y += back * 1.15;
    }

    this.braking = damp(this.braking, this.accel < -2.5 ? 1 : 0, 14, dt);
    if (this.tail instanceof THREE.MeshStandardMaterial) this.tail.emissiveIntensity = 0.6 + this.braking * 2.6;
    else if (this.tail instanceof THREE.MeshBasicMaterial) this.tail.color.copy(TAIL_OFF).lerp(TAIL_ON, this.braking);
  }

  /**
   * The lid of the delivery box, 0 closed to 1 open; `glance` turns the head of the rider to it. Closed, the
   * motorcycle is drawn as always; only while the lid moves it needs three more draw calls.
   */
  openBox(open: number, glance = 0): void {
    this.glance = glance;
    const shapes = boxShapes();
    if (!this.boxMesh || !shapes) return;
    const on = open > 0.001;
    if (on && !this.lid) {
      this.lid = new THREE.Group();
      this.lid.name = "Lid";
      // The hinge is at the front edge, so the box opens to the back.
      this.lid.position.set(0, BOX.rim, BOX.front);
      const top = mesh(shapes.lid, this.boxMesh.material as THREE.Material, this.boxMesh.castShadow);
      top.position.set(0, -BOX.rim, -BOX.front);
      this.lid.add(top, mesh(UNDER_LID, UNDER_LID_PAINT, false));
      this.bottom = mesh(INSIDE, INSIDE_PAINT, false);
      this.bottom.position.set(0, BOX.rim - 0.03, (BOX.front + BOX.back) / 2);
      this.chassis.add(this.lid, this.bottom);
    }
    this.boxMesh.geometry = on ? shapes.open : shapes.whole;
    if (!this.lid || !this.bottom) return;
    this.lid.visible = this.bottom.visible = on;
    this.lid.rotation.x = -open * LID_OPEN;
  }

  /** The middle of the delivery box, in the world. */
  box(out: THREE.Vector3): THREE.Vector3 {
    this.chassis.updateWorldMatrix(true, false);
    return this.chassis.localToWorld(out.set(0, BOX.floor, (BOX.front + BOX.back) / 2));
  }

  /** The parcel lands in the box: the motorcycle dips. */
  bump(): void {
    this.pitch.velocity += 0.42;
    this.nod.velocity += 0.5;
  }

  /** Far away the whole model (8 parts, 4000 triangles) is a few pixels: one simple shape takes its place. */
  setFar(far: boolean): void {
    if (!far && !this.simple) return;
    if (!this.simple) {
      this.simple = new THREE.Mesh(farShape(this.color), FAR_PAINT);
      this.root.add(this.simple);
    }
    this.simple.visible = far;
    this.near.visible = !far;
    if (far) this.simple.rotation.z = this.body.rotation.z;
  }

  /** In the shadow map, or not (then the scene draws a spot under it). */
  castShadows(on: boolean): void {
    if (this.shadows === on) return;
    this.shadows = on;
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = on;
    });
  }

  kick(shift: "up" | "down"): void {
    this.pitch.velocity += shift === "up" ? -0.22 : 0.16;
    this.nod.velocity += shift === "up" ? 0.45 : -0.3;
  }

  dispose(): void {
    this.tail.dispose();
  }
}
