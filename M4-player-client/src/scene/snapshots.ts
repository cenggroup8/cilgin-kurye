import type { SceneCar, ScenePlayer } from "./types.ts";

export const RENDER_DELAY_S = 0.1;
const KEEP = 12;

interface Snapshot<T> {
  t: number;
  items: Map<number, T>;
}

/** `out` (an object that is used again) gets the result when it is given. */
export type Blend<T> = (a: T, b: T, k: number, out?: T) => T;

export class SnapshotBuffer<T extends { id: number }> {
  private readonly list: Snapshot<T>[] = [];
  private offset: number | null = null;
  private readonly blend: Blend<T>;
  readonly delay: number;
  /** The objects that `sample` gives out: made once for each id, so a frame makes no garbage. */
  private readonly pool = new Map<number, T>();
  private readonly out: T[] = [];

  constructor(blend: Blend<T>, delay = RENDER_DELAY_S) {
    this.blend = blend;
    this.delay = delay;
  }

  push(serverTime: number, items: readonly T[], localTime: number): void {
    const last = this.list[this.list.length - 1];
    if (last && serverTime <= last.t) return;
    this.list.push({ t: serverTime, items: new Map(items.map((i) => [i.id, i])) });
    if (this.list.length > KEEP) this.list.shift();
    const seen = localTime - serverTime;
    if (this.offset === null || seen < this.offset) this.offset = seen;
    else this.offset += (seen - this.offset) * 0.02;
  }

  /** The things at this time. The list and its objects are used again by the next call: do not keep them. */
  sample(localTime: number): T[] {
    const out = this.out;
    out.length = 0;
    if (this.list.length === 0 || this.offset === null) return out;
    const t = localTime - this.offset - this.delay;
    let i = this.list.length - 1;
    while (i > 0 && this.list[i]!.t > t) i--;
    const a = this.list[i]!;
    const b = this.list[i + 1];
    const between = b !== undefined && t > a.t;
    const k = between ? (t - a.t) / (b.t - a.t) : 0;
    for (const [id, item] of (between ? b : a).items) {
      const from = between ? a.items.get(id) : undefined;
      let own = this.pool.get(id);
      if (!own) this.pool.set(id, (own = { ...item }));
      out.push(from ? this.blend(from, item, k, own) : Object.assign(own, item));
    }
    return out;
  }

  clear(): void {
    this.list.length = 0;
    this.pool.clear();
    this.offset = null;
  }
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function lerpHeading(a: number, b: number, k: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + d * k + 360) % 360;
}

export const blendPlayer: Blend<ScenePlayer> = (a, b, k, out) => {
  const p = out ? Object.assign(out, b) : { ...b };
  p.x = lerp(a.x, b.x, k);
  p.z = lerp(a.z, b.z, k);
  p.heading = lerpHeading(a.heading, b.heading, k);
  p.lean = lerp(a.lean, b.lean, k);
  p.speed = lerp(a.speed, b.speed, k);
  return p;
};

/**
 * The other cars and riders are drawn a little in the past (RENDER_DELAY_S) so they move smoothly,
 * but the own motorcycle is drawn where the prediction says it is NOW. Between a car and the own
 * motorcycle that is a gap of delay + latency times their speeds: at 15 m/s against a car that
 * comes at 11 m/s it is 4 or 5 metres. The server decides with the real places, so the player
 * falls "without touching anything". `advance` moves each thing forward along its heading by
 * the time it was held back (in place: the objects of `sample`), so the picture and the server meet at the same place.
 */
export const EXTRAPOLATE_S = RENDER_DELAY_S + 0.04;

export function advance<T extends { x: number; z: number; heading: number; speed?: number }>(items: T[], seconds = EXTRAPOLATE_S): T[] {
  for (const item of items) {
    const speed = item.speed ?? 0;
    if (!(speed > 0.2)) continue;
    const rad = (item.heading * Math.PI) / 180; // clockwise from north; north is -z
    item.x += Math.sin(rad) * speed * seconds;
    item.z -= Math.cos(rad) * speed * seconds;
  }
  return items;
}

export const blendCar: Blend<SceneCar> = (a, b, k, out) => {
  const c = out ? Object.assign(out, b) : { ...b };
  c.x = lerp(a.x, b.x, k);
  c.z = lerp(a.z, b.z, k);
  c.heading = lerpHeading(a.heading, b.heading, k);
  if (a.speed !== undefined && b.speed !== undefined) c.speed = lerp(a.speed, b.speed, k);
  return c;
};
