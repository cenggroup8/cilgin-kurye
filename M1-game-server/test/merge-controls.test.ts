import { describe, expect, it } from "vitest";
import { mergeControls, ControlQueue } from "../src/loop/merge-controls.js";
import type { ControlInput, FindMeInput, MergedControl } from "../src/loop/types.js";
import { defaultControl } from "../src/state/world.js";

function controls(n: number): MergedControl[] {
  return Array.from({ length: n }, (_, i) => defaultControl(i));
}

describe("mergeControls (legacy, no queue)", () => {
  it("uses the highest seq when multiple controls arrive for one player", () => {
    const cur = controls(2);
    const incoming: ControlInput[] = [
      { player: 0, seq: 2, throttle: 0.5, brake: 0, steer: 0 },
      { player: 0, seq: 5, throttle: 1, brake: 0, steer: -0.3 },
      { player: 0, seq: 3, throttle: 0.7, brake: 0.1, steer: 0.2 },
    ];
    mergeControls(cur, incoming, []);
    expect(cur[0]!.seq).toBe(5);
    expect(cur[0]!.throttle).toBe(1);
    expect(cur[0]!.steer).toBe(-0.3);
  });

  it("keeps previous control when no input arrives", () => {
    const cur = controls(2);
    cur[1]!.throttle = 0.8;
    cur[1]!.seq = 10;
    mergeControls(cur, [], []);
    expect(cur[1]!.throttle).toBe(0.8);
    expect(cur[1]!.seq).toBe(10);
  });

  it("does not update if incoming seq is not higher", () => {
    const cur = controls(2);
    cur[0]!.seq = 10;
    cur[0]!.throttle = 0.5;
    mergeControls(cur, [{ player: 0, seq: 10, throttle: 1, brake: 0, steer: 0 }], []);
    expect(cur[0]!.throttle).toBe(0.5); // unchanged
  });

  it("returns find-me players from any message in the tick", () => {
    const cur = controls(4);
    const findMe: FindMeInput[] = [{ player: 1 }, { player: 3 }, { player: 1 }];
    const result = mergeControls(cur, [], findMe);
    expect(result).toEqual(new Set([1, 3]));
  });

  it("handles multiple players in one tick", () => {
    const cur = controls(4);
    const incoming: ControlInput[] = [
      { player: 0, seq: 1, throttle: 1, brake: 0, steer: 0 },
      { player: 2, seq: 1, throttle: 0.5, brake: 0.5, steer: 1 },
    ];
    mergeControls(cur, incoming, []);
    expect(cur[0]!.throttle).toBe(1);
    expect(cur[2]!.throttle).toBe(0.5);
    expect(cur[1]!.throttle).toBe(0); // untouched
  });
});

describe("ControlQueue", () => {
  it("drains one control per tick in FIFO order", () => {
    const q = new ControlQueue(2);
    const cur = controls(2);
    q.push([
      { player: 0, seq: 1, throttle: 0.3, brake: 0, steer: 0 },
      { player: 0, seq: 2, throttle: 0.6, brake: 0, steer: 0 },
      { player: 0, seq: 3, throttle: 0.9, brake: 0, steer: 0 },
    ]);
    q.drain(cur);
    expect(cur[0]!.seq).toBe(1);
    expect(cur[0]!.throttle).toBe(0.3);
    q.drain(cur);
    expect(cur[0]!.seq).toBe(2);
    expect(cur[0]!.throttle).toBe(0.6);
    q.drain(cur);
    expect(cur[0]!.seq).toBe(3);
    expect(cur[0]!.throttle).toBe(0.9);
  });

  it("keeps last control when queue is empty", () => {
    const q = new ControlQueue(2);
    const cur = controls(2);
    q.push([{ player: 0, seq: 1, throttle: 0.5, brake: 0, steer: 0.2 }]);
    q.drain(cur);
    expect(cur[0]!.throttle).toBe(0.5);
    q.drain(cur); // empty now
    expect(cur[0]!.throttle).toBe(0.5); // unchanged
    expect(cur[0]!.seq).toBe(1);
  });

  it("drops oldest when queue exceeds 4", () => {
    const q = new ControlQueue(1);
    const cur = controls(1);
    q.push([
      { player: 0, seq: 1, throttle: 0.1, brake: 0, steer: 0 },
      { player: 0, seq: 2, throttle: 0.2, brake: 0, steer: 0 },
      { player: 0, seq: 3, throttle: 0.3, brake: 0, steer: 0 },
      { player: 0, seq: 4, throttle: 0.4, brake: 0, steer: 0 },
      { player: 0, seq: 5, throttle: 0.5, brake: 0, steer: 0 },
    ]);
    expect(q.pending(0)).toBe(4);
    q.drain(cur);
    expect(cur[0]!.seq).toBe(2); // seq 1 was dropped
  });

  it("handles multiple players independently", () => {
    const q = new ControlQueue(3);
    const cur = controls(3);
    q.push([
      { player: 0, seq: 1, throttle: 1, brake: 0, steer: 0 },
      { player: 2, seq: 1, throttle: 0.5, brake: 0, steer: 0 },
    ]);
    q.drain(cur);
    expect(cur[0]!.throttle).toBe(1);
    expect(cur[1]!.throttle).toBe(0); // no input
    expect(cur[2]!.throttle).toBe(0.5);
  });

  it("does not apply a control with lower or equal seq", () => {
    const q = new ControlQueue(1);
    const cur = controls(1);
    cur[0]!.seq = 5;
    cur[0]!.throttle = 0.8;
    q.push([{ player: 0, seq: 3, throttle: 0.1, brake: 0, steer: 0 }]);
    q.drain(cur);
    expect(cur[0]!.throttle).toBe(0.8); // seq 3 < 5, ignored
  });

  it("clear empties all queues", () => {
    const q = new ControlQueue(2);
    q.push([
      { player: 0, seq: 1, throttle: 1, brake: 0, steer: 0 },
      { player: 1, seq: 1, throttle: 1, brake: 0, steer: 0 },
    ]);
    q.clear();
    expect(q.pending(0)).toBe(0);
    expect(q.pending(1)).toBe(0);
  });
});

describe("mergeControls with queue", () => {
  it("pushes and drains through the queue in one call", () => {
    const q = new ControlQueue(2);
    const cur = controls(2);
    // Tick 1: two controls arrive
    mergeControls(cur, [
      { player: 0, seq: 1, throttle: 0.3, brake: 0, steer: 0 },
      { player: 0, seq: 2, throttle: 0.6, brake: 0, steer: 0 },
    ], [], q);
    expect(cur[0]!.seq).toBe(1); // oldest consumed
    expect(cur[0]!.throttle).toBe(0.3);

    // Tick 2: no new controls, second one is drained
    mergeControls(cur, [], [], q);
    expect(cur[0]!.seq).toBe(2);
    expect(cur[0]!.throttle).toBe(0.6);

    // Tick 3: empty queue, previous stays
    mergeControls(cur, [], [], q);
    expect(cur[0]!.seq).toBe(2);
    expect(cur[0]!.throttle).toBe(0.6);
  });

  it("find-me still works with queue", () => {
    const q = new ControlQueue(4);
    const cur = controls(4);
    const result = mergeControls(cur, [], [{ player: 2 }], q);
    expect(result).toEqual(new Set([2]));
  });
});
