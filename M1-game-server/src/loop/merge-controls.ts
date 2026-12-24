// Kontrollerin birleştirilmesi (M1-1, plan 3.3).
// Oyuncu başına FIFO kuyruk: tick başına en eski kontrol alınır, kuyruk boşsa
// önceki kontrolün değerleri korunur. 4'ten uzun kuyrukta baştakiler atılır.
// "Find me" olay tabanlı: tick içinde herhangi bir mesajda varsa sayılır.

import type { ControlInput, FindMeInput, MergedControl } from "./types.js";

/** Maximum queued controls per player. Longer queues mean the phone is too far ahead. */
const MAX_QUEUED = 4;

/**
 * Per-player FIFO control queue.
 * M2's `take()` delivers all controls between two ticks. Instead of picking the
 * newest, the queue feeds one per tick in seq order so the phone's per-control
 * prediction lines up with the server.
 */
export class ControlQueue {
  private readonly queues: ControlInput[][] = [];

  constructor(playerCount: number) {
    for (let i = 0; i < playerCount; i++) this.queues.push([]);
  }

  /** Push incoming controls into per-player queues, sorted by seq. */
  push(incoming: readonly ControlInput[]): void {
    for (const c of incoming) {
      const q = this.queues[c.player];
      if (!q) continue;
      q.push(c);
      while (q.length > MAX_QUEUED) q.shift();
    }
  }

  /**
   * Consume one control per player (the oldest in the queue) and write it
   * into `current`. If the queue is empty, the previous values stay.
   * Returns the set of players whose control changed this tick.
   */
  drain(current: MergedControl[]): void {
    for (let i = 0; i < current.length; i++) {
      const q = this.queues[i];
      if (!q || q.length === 0) continue;
      const next = q.shift()!;
      const slot = current[i]!;
      if (next.seq > slot.seq) {
        slot.seq = next.seq;
        slot.throttle = next.throttle;
        slot.brake = next.brake;
        slot.steer = next.steer;
      }
    }
  }

  /** Number of queued controls for a player. */
  pending(player: number): number {
    return this.queues[player]?.length ?? 0;
  }

  /**
   * The phone of this player is away: nobody holds the throttle. `seq` stays, so the phone
   * goes on from its own numbers when it comes back.
   */
  release(slot: MergedControl): void {
    const q = this.queues[slot.player];
    if (q) q.length = 0;
    releaseControl(slot);
  }

  /** Drop all queued controls (e.g. on reset). */
  clear(): void {
    for (const q of this.queues) q.length = 0;
  }
}

/**
 * Merges incoming controls into the existing control array (mutates `current`).
 * Returns the set of players who sent a "Find me" this tick.
 *
 * When a ControlQueue is provided, controls go through the queue (one per tick).
 * Without a queue, the old behaviour is used: highest seq wins within the tick.
 */
export function mergeControls(
  current: MergedControl[],
  incoming: readonly ControlInput[],
  findMe: readonly FindMeInput[],
  queue?: ControlQueue,
): Set<number> {
  if (queue) {
    queue.push(incoming);
    queue.drain(current);
  } else {
    // Legacy path: pick highest seq per player within this tick
    for (const c of incoming) {
      const slot = current[c.player];
      if (slot && c.seq > slot.seq) {
        slot.seq = c.seq;
        slot.throttle = c.throttle;
        slot.brake = c.brake;
        slot.steer = c.steer;
      }
    }
  }

  const findMePlayers = new Set<number>();
  for (const f of findMe) findMePlayers.add(f.player);
  return findMePlayers;
}

/** A new game: no old numbers, values or waiting controls. A phone that counts on is not affected. */
export function clearControls(current: MergedControl[], queue?: ControlQueue): void {
  for (const slot of current) {
    slot.seq = 0;
    slot.throttle = slot.brake = slot.steer = 0;
  }
  queue?.clear();
}

/** Throttle, brake and steer back to 0; the order number stays. */
export function releaseControl(slot: MergedControl): void {
  slot.throttle = slot.brake = slot.steer = 0;
}
