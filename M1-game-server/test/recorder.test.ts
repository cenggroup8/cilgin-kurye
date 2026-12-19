import { describe, expect, it } from "vitest";
import { GameRecorder, parseRecording, StreamRecorder } from "../src/state/recorder.js";
import { createInitialWorld, TICK_RATE } from "../src/state/world.js";
import { emptyTickInput, type TickInput } from "../src/loop/types.js";

describe("GameRecorder", () => {
  it("produces valid NDJSON with header and entries", () => {
    const rec = new GameRecorder(42);
    const world = createInitialWorld();

    // Simulate 3 ticks
    for (let i = 0; i < 3; i++) {
      world.tick = i + 1;
      rec.afterTick(world, emptyTickInput());
    }

    const ndjson = rec.toNdjson();
    const lines = ndjson.trim().split("\n");
    expect(lines).toHaveLength(4); // 1 header + 3 entries

    const header = JSON.parse(lines[0]!);
    expect(header).toEqual({ type: "header", seed: 42, tickRate: TICK_RATE, version: 1 });

    const entry1 = JSON.parse(lines[1]!);
    expect(entry1.type).toBe("tick");
    expect(entry1.tick).toBe(1);
  });

  it("records input data in each entry", () => {
    const rec = new GameRecorder(99);
    const world = createInitialWorld();
    world.tick = 1;

    const input: TickInput = {
      ...emptyTickInput(),
      controls: [{ player: 0, seq: 5, throttle: 1, brake: 0, steer: -0.5 }],
    };
    rec.afterTick(world, input);

    const ndjson = rec.toNdjson();
    const { entries } = parseRecording(ndjson);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.input.controls).toHaveLength(1);
    expect(entries[0]!.input.controls[0]!.throttle).toBe(1);
  });
});

describe("parseRecording", () => {
  it("roundtrips header and entries", () => {
    const rec = new GameRecorder(123);
    const world = createInitialWorld();

    for (let i = 0; i < 5; i++) {
      world.tick = i + 1;
      rec.afterTick(world, emptyTickInput());
    }

    const { header, entries } = parseRecording(rec.toNdjson());
    expect(header.seed).toBe(123);
    expect(entries).toHaveLength(5);
    expect(entries[4]!.tick).toBe(5);
  });

  it("throws on empty input", () => {
    expect(() => parseRecording("")).toThrow();
  });

  it("throws when first line is not a header", () => {
    expect(() => parseRecording('{"type":"tick","tick":1,"input":{}}')).toThrow("header");
  });
});

describe("a recording that was cut", () => {
  const header = '{"type":"header","seed":1,"tickRate":30,"version":1}';
  const line = (tick: number) => JSON.stringify({ type: "tick", tick, input: emptyTickInput() });

  it("plays without its last line when that one is not whole", () => {
    const cut = [header, line(1), line(2), line(3).slice(0, 20)].join("\n");
    expect(parseRecording(cut).entries.map((e) => e.tick)).toEqual([1, 2]);
  });

  it("a broken line in the middle is still an error", () => {
    expect(() => parseRecording([header, line(1).slice(0, 20), line(2)].join("\n"))).toThrow();
  });
});

describe("StreamRecorder", () => {
  it("writes the same lines as GameRecorder, one at a time", () => {
    const world = createInitialWorld();
    const kept = new GameRecorder(9);
    const written: string[] = [];
    const stream = new StreamRecorder(9, (line) => written.push(line));
    for (let i = 0; i < 4; i++) {
      world.tick = i + 1;
      const input: TickInput = { ...emptyTickInput(), controls: [{ player: 0, seq: i, throttle: 1, brake: 0, steer: 0 }] };
      kept.afterTick(world, input);
      stream.afterTick(world, input);
    }
    expect(written.every((l) => l.endsWith("\n"))).toBe(true);
    expect(written.join("")).toBe(kept.toNdjson());
    expect(stream.ticksWritten).toBe(4);
    expect(parseRecording(written.join("")).entries).toHaveLength(4);
  });
});
