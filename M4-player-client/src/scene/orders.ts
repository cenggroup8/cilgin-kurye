import * as THREE from "three";
import type { BikeModel } from "./bike.ts";
import { Blocks } from "./blocks.ts";
import { hash } from "./city.ts";
import { drawCustomer, drawParcel, handsHeight, LOOKS, type Pose } from "./customers.ts";
import type { GroundShadows } from "./ground-shadows.ts";
import { damp, dampAngle } from "./motion.ts";
import type { ViewTest } from "./pool.ts";
import { roadWidth } from "./pose.ts";
import type { CityPlan, SceneOrder } from "./types.ts";

/** Seconds from the stop in the depot until the box is closed: `PICKUP_S` of M1 (the motorcycle stands that long). */
export const PICKUP_S = 1.1;
/** Behind the edge of the road, in the middle of the sidewalk, m. */
const SIDEWALK_M = 1.6;
/** Along the road from the point: a street lamp stands right behind it, m. */
const ASIDE_M = 1.8;
/** A customer keeps at least this far from the motorcycle, m. */
const ROOM_M = 1.7;
/** Never further away than this, whatever the graphics level shows, m. */
const FAR_M = 90;
/** From here on the customer sees the rider come, and from there on it is beside itself with joy, m. */
const SEES_M = 55;
const NEAR_M = 14;

/** The parcel is this big in the depot (the next one, and those behind it) and in the box, m. */
const READY_SIZE = 0.85;
const LINE_SIZE = 0.68;
const PACKED_SIZE = 0.36;

/** Every package of the queue is one parcel in a line, up to this many. */
const LINE_MOST = 8;
const LINE_STEP_M = 1.15;

const HAND_OVER_S = 0.5;
const GOES_S = 1.35;
const GONE_S = 2.1;

export function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/** 0 to 1 between two times, soft at both ends. */
function between(t: number, from: number, to: number): number {
  return ease((t - from) / (to - from));
}

/** How far the lid is open while the box is loaded: up, wait for the parcel, down with a small bounce. */
export function loadingLid(t: number): number {
  const shut = between(t, 0.8, 1);
  const bounce = t > 1 && t < 1.18 ? Math.sin(((t - 1) / 0.18) * Math.PI) * 0.07 : 0;
  return between(t, 0, 0.24) * (1 - shut) + bounce;
}

/** The way of the parcel into the box, 0 to 1. */
export function loadingWay(t: number): number {
  return between(t, 0.12, 0.76);
}

/**
 * Where the customer of a delivery point stands: on the sidewalk behind the edge of the road, beside the lamp.
 * `nx`, `nz` point away from the road.
 */
export function customerSpot(plan: CityPlan, target: { x: number; z: number }): { x: number; z: number; nx: number; nz: number } {
  const half = roadWidth(plan.grid) / 2;
  let best = Infinity;
  let nx = 0;
  let nz = 0;
  for (const n of plan.nodes) {
    const dx = target.x - n.x;
    const dz = target.z - n.z;
    const offX = Math.abs(Math.abs(dx) - half);
    const offZ = Math.abs(Math.abs(dz) - half);
    if (offX < best) [best, nx, nz] = [offX, Math.sign(dx), 0];
    if (offZ < best) [best, nx, nz] = [offZ, 0, Math.sign(dz)];
  }
  return { x: target.x + nx * SIDEWALK_M + Math.abs(nz) * ASIDE_M, z: target.z + nz * SIDEWALK_M + Math.abs(nx) * ASIDE_M, nx, nz };
}

/**
 * Where the next parcel waits: in the pick-up circle, in front of a rider at the start and beside the way out.
 * The others stand behind it, `step` metres (z) from each other, away from the way out.
 */
export function parcelSpot(store: CityPlan["stores"][number], size: number): { x: number; z: number; step: number } {
  const { x, z } = store.pickup;
  const north = z < size / 2;
  return { x: x + (x < size / 2 ? 4.3 : -4.3), z: z + (north ? -2.6 : 2.6), step: north ? LINE_STEP_M : -LINE_STEP_M };
}

interface Customer {
  look: number;
  x: number;
  z: number;
  ground: number;
  /** Where the sidewalk is, seen from the road. */
  nx: number;
  nz: number;
  targetX: number;
  targetZ: number;
  yaw: number;
  joy: number;
  fade: number;
  clock: number;
  /** Seconds since it got the parcel, or -1. */
  got: number;
  readonly from: THREE.Vector3;
}

interface Track {
  had: boolean;
  /** `loadTicks` of the last state: when it goes up, a package was picked up. */
  ticks: number;
  /** Seconds of the loading, or -1. */
  load: number;
  /** Seconds since the last delivery, for the lid; or -1. */
  gave: number;
  readonly from: THREE.Vector3;
  customer: Customer | null;
  seen: number;
}

/**
 * The orders of the game: the parcel that waits in the depot and flies into the box of the motorcycle, and the
 * customer who waits at the delivery point, waves, jumps and goes away happy. The server knows nothing of this:
 * it all follows from `hasPackage` and the target of each player.
 */
export class OrderLayer {
  readonly blocks = new Blocks();
  private readonly plan: CityPlan;
  private readonly groundAt: (x: number, z: number) => number;
  private readonly tracks = new Map<number, Track>();
  /** Customers with their parcel, on their way out. */
  private readonly happy: Customer[] = [];
  private readonly spots: { x: number; z: number; y: number; step: number }[];
  /** The line of each team: how big each parcel is, 0 to 1, and how many steps the line still has to move up. */
  private readonly lines: { sizes: number[]; behind: number }[];
  private frame = 0;
  private clock = 0;
  private readonly v = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly pose: Pose = { x: 0, y: 0, z: 0, yaw: 0, jump: 0, stretch: 1, rightArm: 0, leftArm: 0, kick: 0, tilt: 0, fade: 1 };

  constructor(plan: CityPlan, groundAt: (x: number, z: number) => number) {
    this.plan = plan;
    this.groundAt = groundAt;
    this.spots = plan.stores.map((s) => {
      const p = parcelSpot(s, plan.world.size_m);
      return { ...p, y: groundAt(p.x, p.z) };
    });
    this.lines = plan.stores.map(() => ({ sizes: Array.from({ length: LINE_MOST }, () => 0), behind: 0 }));
  }

  castShadows(on: boolean): void {
    this.blocks.mesh.castShadow = on;
  }

  /** The game is over: the next one starts without anything of this one. */
  clear(bikes: ReadonlyMap<number, BikeModel>): void {
    this.tracks.clear();
    this.happy.length = 0;
    for (const line of this.lines) {
      line.sizes.fill(0);
      line.behind = 0;
    }
    for (const bike of bikes.values()) bike.openBox(0);
  }

  /** `waiting`: the parcels in the queue of each team. `focus`: what is far from there is not drawn. */
  update(orders: readonly SceneOrder[], waiting: readonly number[], bikes: ReadonlyMap<number, BikeModel>, seconds: number, focus: { x: number; z: number }, range: number, view?: ViewTest, shade?: GroundShadows): void {
    // The first frame of a game can come out a little below 0: the browser counts it from before the start.
    const dt = Math.max(0, seconds);
    this.frame++;
    this.clock += dt;
    this.blocks.begin();
    const far = Math.min(range, FAR_M);
    const near = (x: number, z: number) => Math.abs(x - focus.x) < far && Math.abs(z - focus.z) < far;

    for (const order of orders) this.follow(order, bikes.get(order.id), dt, near, view, shade);
    for (const [id, track] of this.tracks) {
      if (track.seen === this.frame) continue;
      this.tracks.delete(id);
      bikes.get(id)?.openBox(0);
    }

    for (let i = this.happy.length - 1; i >= 0; i--) {
      const c = this.happy[i]!;
      c.got += dt;
      if (c.got > GONE_S) this.happy.splice(i, 1);
      else if (near(c.x, c.z)) this.goodbye(c, dt, view, shade);
    }

    for (let team = 0; team < this.spots.length; team++) this.drawLine(team, waiting[team] ?? 0, dt, near, view, shade);
    this.blocks.end();
  }

  /** One parcel for every package in the queue of the team, and none for an empty queue. */
  private drawLine(team: number, waiting: number, dt: number, near: (x: number, z: number) => boolean, view?: ViewTest, shade?: GroundShadows): void {
    const spot = this.spots[team]!;
    const line = this.lines[team]!;
    line.behind = Math.max(0, line.behind - dt * 2.2);
    const seen = near(spot.x, spot.z);
    for (let i = 0; i < LINE_MOST; i++) {
      const grown = (line.sizes[i] = i < waiting ? Math.min(1, line.sizes[i]! + dt * 2.6) : Math.max(0, line.sizes[i]! - dt * 4));
      if (grown <= 0 || !seen) continue;
      const place = i + ease(line.behind % 1) + Math.floor(line.behind);
      const z = spot.z + place * spot.step;
      if (view && !view.sees(spot.x, spot.y + 1, z, 1.2)) continue;
      const first = 1 - Math.min(1, place);
      const size = ease(grown) * (LINE_SIZE + (READY_SIZE - LINE_SIZE) * first);
      // The next one floats and turns, the others stand on the floor.
      const y = spot.y + (0.42 + Math.sin(this.clock * 2.4 + team) * 0.09) * first;
      drawParcel(this.blocks, spot.x, y, z, ((this.clock * 0.9) % Math.PI) * first + (1 - first) * i * 0.25, size);
      shade?.add(spot.x, spot.y, z, 0, 1.1 * size, 1.1 * size, 0);
    }
  }

  private follow(order: SceneOrder, bike: BikeModel | undefined, dt: number, near: (x: number, z: number) => boolean, view?: ViewTest, shade?: GroundShadows): void {
    let track = this.tracks.get(order.id);
    const known = track !== undefined;
    if (!track) this.tracks.set(order.id, (track = { had: order.hasPackage, ticks: 0, load: -1, gave: -1, from: new THREE.Vector3(), customer: null, seen: 0 }));
    track.seen = this.frame;

    if (order.hasPackage && (order.loadTicks > track.ticks || (known && !track.had))) {
      // The first parcel of the line is the one that flies.
      const spot = this.spots[order.team];
      if (spot) track.from.set(spot.x, spot.y + 0.42, spot.z);
      track.load = order.loadTicks > 0 ? Math.max(0, PICKUP_S - order.loadTicks / 30) : 0;
      track.gave = -1;
      const line = this.lines[order.team];
      if (line) {
        // The first one is in the air now; the others move up.
        line.sizes.push(0);
        line.sizes.shift();
        line.behind = Math.min(2, line.behind + 1);
      }
    }
    if (known && track.had && !order.hasPackage && track.customer) {
      const c = track.customer;
      c.got = 0;
      c.fade = 1;
      if (bike) bike.box(c.from);
      else c.from.set(c.targetX, c.ground + 1, c.targetZ);
      this.happy.push(c);
      track.customer = null;
      track.load = -1;
      track.gave = 0;
    }
    track.had = order.hasPackage;
    track.ticks = order.loadTicks;
    this.fillBox(track, bike, dt, near);

    if (!order.hasPackage || !order.target) {
      track.customer = null;
      return;
    }
    const { x, z } = order.target;
    if (!track.customer || track.customer.targetX !== x || track.customer.targetZ !== z) track.customer = this.invite(order.id, x, z);
    const c = track.customer;
    // It comes and goes softly at the edge of what is drawn.
    c.fade = damp(c.fade, near(c.x, c.z) ? 1 : 0, 5, dt);
    if (c.fade > 0.02) this.wait(c, bike, dt, view, shade);
  }

  /** The lid and the parcel on its way into the box. */
  private fillBox(track: Track, bike: BikeModel | undefined, dt: number, near: (x: number, z: number) => boolean): void {
    if (track.load >= 0) {
      const before = track.load;
      track.load += dt;
      const t = track.load;
      if (!bike || t > PICKUP_S + 0.1) {
        track.load = -1;
        bike?.openBox(0);
        return;
      }
      bike.openBox(loadingLid(t), 1 - between(t, 0.75, 1.05));
      const way = loadingWay(t);
      if (before < 0.76 && t >= 0.76) bike.bump();
      if (t < 0.98 && near(bike.root.position.x, bike.root.position.z)) {
        // Over the box first, then down into it.
        bike.box(this.to);
        const { from } = track;
        const over = Math.max(from.y, this.to.y) + 1.7;
        const a = (1 - way) * (1 - way);
        const b = 2 * way * (1 - way);
        const c = way * way;
        const mx = from.x + (this.to.x - from.x) * 0.8;
        const mz = from.z + (this.to.z - from.z) * 0.8;
        drawParcel(
          this.blocks,
          a * from.x + b * mx + c * this.to.x,
          a * from.y + b * over + c * this.to.y,
          a * from.z + b * mz + c * this.to.z,
          bike.root.rotation.y + (1 - way) * 5,
          READY_SIZE + (PACKED_SIZE - READY_SIZE) * way,
        );
      }
      return;
    }
    if (track.gave < 0) return;
    track.gave += dt;
    const t = track.gave;
    bike?.openBox(between(t, 0, 0.14) * (1 - between(t, 0.42, 0.62)));
    if (t > 0.65) track.gave = -1;
  }

  private invite(id: number, x: number, z: number): Customer {
    const spot = customerSpot(this.plan, { x, z });
    const chance = hash(x, z, id);
    return {
      look: Math.floor(chance * LOOKS.length) % LOOKS.length, x: spot.x, z: spot.z, nx: spot.nx, nz: spot.nz, targetX: x, targetZ: z,
      ground: this.groundAt(spot.x, spot.z), yaw: Math.atan2(spot.nx, spot.nz), joy: 0, fade: 0, clock: chance * 10, got: -1, from: new THREE.Vector3(),
    };
  }

  private draw(c: Customer, view?: ViewTest, shade?: GroundShadows): void {
    if (view && !view.sees(c.x, c.ground + 1.2, c.z, 2)) return;
    const p = this.pose;
    p.x = c.x;
    p.y = c.ground;
    p.z = c.z;
    p.yaw = c.yaw;
    p.fade = c.fade;
    drawCustomer(this.blocks, c.look, p);
    if (c.fade > 0.5) shade?.add(c.x, c.ground, c.z, 0, 0.95 - p.jump * 0.4, 0.95 - p.jump * 0.4, p.jump * 0.6);
  }

  /** Waits for the rider: waves, and jumps higher the nearer the food is. */
  private wait(c: Customer, bike: BikeModel | undefined, dt: number, view?: ViewTest, shade?: GroundShadows): void {
    c.clock += dt;
    const rider = bike?.root.position;
    const dx = rider ? rider.x - c.x : 0;
    const dz = rider ? rider.z - c.z : 0;
    const away = rider ? Math.hypot(dx, dz) : Infinity;
    c.joy = damp(c.joy, 1 - ease((away - NEAR_M) / (SEES_M - NEAR_M)), 4, dt);
    // Towards the rider; until it comes, towards the road.
    c.yaw = dampAngle(c.yaw, away < SEES_M * 1.6 ? Math.atan2(-dx, -dz) : Math.atan2(c.nx, c.nz), 7, dt);
    if (away < ROOM_M && away > 0.01) {
      c.x -= (dx / away) * (ROOM_M - away);
      c.z -= (dz / away) * (ROOM_M - away);
    }
    const p = this.pose;
    const t = c.clock;
    const joy = c.joy;
    const hop = Math.sin(t * (6 + joy * 2.4));
    const air = Math.max(0, hop) * joy;
    p.jump = air * 0.5;
    p.stretch = 1 + air * 0.08 - Math.max(0, -hop) * joy * 0.13 + Math.sin(t * 2.2) * 0.008;
    // One hand waves all the time, the other one joins when the food is near.
    p.rightArm = 2.45 + Math.sin(t * (7 + joy * 6)) * 0.42;
    p.leftArm = 0.18 + ease((joy - 0.45) / 0.35) * (2.3 + Math.sin(t * 13 + 1) * 0.4);
    p.kick = air * 0.55;
    p.tilt = Math.sin(t * 3.1) * (0.06 + joy * 0.08);
    this.draw(c, view, shade);
  }

  /** Has the food: holds it up, jumps once more and fades away. */
  private goodbye(c: Customer, dt: number, view?: ViewTest, shade?: GroundShadows): void {
    const t = c.got;
    c.clock += dt;
    const has = ease(t / HAND_OVER_S);
    const hop = Math.sin(Math.max(0, t - 0.3) * 9.5);
    const air = t > 0.3 ? Math.max(0, hop) : 0;
    const p = this.pose;
    p.jump = air * 0.62;
    p.stretch = 1 + air * 0.1 - (t > 0.3 ? Math.max(0, -hop) * 0.14 : 0);
    p.rightArm = p.leftArm = 2.45 + has * 0.35;
    p.kick = air * 0.7;
    p.tilt = Math.sin(t * 9) * 0.1;
    // A turn on the spot, for joy.
    c.yaw += dt * 9 * between(t, 0.55, 0.75) * (1 - between(t, 1.15, 1.3));
    c.fade = 1 - between(t, GOES_S, GONE_S);
    this.draw(c, view, shade);

    this.v.set(c.x, c.ground + p.jump + handsHeight(c.look), c.z);
    const arc = 4 * has * (1 - has) * 0.7;
    this.v.lerpVectors(c.from, this.v, has);
    drawParcel(this.blocks, this.v.x, this.v.y + arc, this.v.z, c.yaw, PACKED_SIZE + has * 0.24, c.fade);
  }
}

