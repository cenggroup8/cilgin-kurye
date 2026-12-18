import { describe, expect, it } from "vitest";
import { decode } from "@msgpack/msgpack";
import { emptyAdminState, toAdminState } from "../src/broadcast/adminState.js";
import { attachBroadcast, type HubServer } from "../src/broadcast/broadcastHub.js";
import type { Session } from "../src/session/types.js";

// The check of the admin page, copied from M5-1 `src/comm/protocol.ts` (#114, `state()`).
// The page drops a whole `state` or `snapshot` message when this says false.
type R = Record<string, unknown>;
const record = (v: unknown): v is R => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (v: unknown) => record(v) && finite(v.id) && finite(v.x) && finite(v.z);
function panelAccepts(value: unknown): boolean {
  return record(value) && typeof value.phase === "string" &&
    ["lobby", "countdown", "playing", "paused", "ended"].includes(value.phase) &&
    typeof value.gameCode === "string" && finite(value.timeLeftSeconds) &&
    Array.isArray(value.players) && value.players.every((p) =>
      point(p) && finite((p as R).team) && typeof (p as R).fallen === "boolean") &&
    Array.isArray(value.npcCars) && value.npcCars.every(point) &&
    Array.isArray(value.deliveryPoints) && value.deliveryPoints.every(point) &&
    Array.isArray(value.obstacles) && value.obstacles.every((o) =>
      record(o) && finite(o.id) && typeof o.type === "string" &&
      finite(o.segment) && finite(o.lane) && finite(o.pos));
}

/** A game state in the shape of M1-1 `buildGameState` (#78). */
function m1Game() {
  const pose = (x: number, z: number, fallen = false) => ({ x, z, heading: 90, speed: 6, lean: 0, sliding: false, fallen });
  const delivery = (targetPoint: number, x: number, z: number) => ({
    hasPackage: targetPoint >= 0, targetPoint, targetPoints: 0, compassTarget: { x, z }, findMeCooldown: 0,
  });
  return {
    tick: 120,
    phase: "playing",
    gameTimeSeconds: 4,
    remainingSeconds: 296,
    players: [
      { index: 0, team: 0, name: "a", isBot: false, connected: true, pose: pose(10, 20),
        control: { throttle: 1 }, delivery: delivery(3, 150, 200), penaltySeconds: 0 },
      { index: 5, team: 2, name: "b", isBot: true, connected: true, pose: pose(30, 40, true),
        control: { throttle: 0 }, delivery: delivery(-1, 0, 0), penaltySeconds: 2 },
    ],
    scores: [{ team: 0, score: 100 }],
    obstacles: [{ id: 7, type: "accident", segment: 12, lane: 1, pos: 0.4, endTick: 900, source: "admin" }],
    obstacleVersion: 3,
    quake: null,
    npcCars: [{ id: 2, x: 55, z: 66, heading: 0, speed: 9, lane: 0, size: 1 }],
    queues: [{ team: 0, waiting: 2, size: 5, nextInSeconds: 12, delivered: 4, missed: 1, total: 13 }],
  };
}

describe("M2-3 admin state (AdminState of M5-1, #114)", () => {
  it("turns M1's game state into the shape the admin page accepts", () => {
    const s = toAdminState(m1Game(), "123456");
    expect(panelAccepts(s)).toBe(true);
    expect(s).toEqual({
      phase: "playing",
      timeLeftSeconds: 296,
      gameCode: "123456",
      players: [
        { id: 0, team: 0, name: "a", bot: false, connected: true, x: 10, z: 20, fallen: false },
        { id: 5, team: 2, name: "b", bot: true, connected: true, x: 30, z: 40, fallen: true },
      ],
      npcCars: [{ id: 2, x: 55, z: 66 }],
      obstacles: [{ id: 7, type: "accident", segment: 12, lane: 1, pos: 0.4 }],
      // Only the player with a target; id is the player's index.
      deliveryPoints: [{ id: 0, x: 150, z: 200 }],
      // The package queue of each team goes as it is.
      queues: [{ team: 0, waiting: 2, size: 5, nextInSeconds: 12, delivered: 4, missed: 1, total: 13 }],
    });
  });

  it("M1's state as it is would be dropped by the page", () => {
    expect(panelAccepts(m1Game())).toBe(false);
  });

  it("missing or broken fields still give a state the page accepts", () => {
    for (const game of [null, undefined, {}, { phase: "warmup" }, { players: [{}], npcCars: [null], obstacles: [{ id: "x" }] }]) {
      expect(panelAccepts(toAdminState(game))).toBe(true);
    }
    expect(toAdminState({ phase: "warmup" }).phase).toBe("lobby");
    expect(panelAccepts(emptyAdminState("000000"))).toBe(true);
  });

  it("the hub sends the AdminState live and in the snapshot, also before the first tick", () => {
    const sent: { connId: number; msg: unknown }[] = [];
    const server: HubServer = {
      registry: { adminConn: 9, playerConns: () => [] } as unknown as HubServer["registry"],
      send: (connId, msg) => sent.push({ connId, msg }),
      sendRaw: (connId, bytes) => sent.push({ connId, msg: decode(bytes) }),
    };
    const hub = attachBroadcast({ server, timers: false, gameCode: () => "654321" });
    const admin = { connId: 9, role: "admin" } as unknown as Session;

    hub.onMessage(admin, { t: "snapshot_get" });
    const first = sent.pop()!.msg as R;
    expect(first.t).toBe("snapshot");
    expect(panelAccepts(first.state)).toBe(true);
    expect((first.state as R).gameCode).toBe("654321");

    hub.publish({ tick: 120, game: m1Game() });
    const live = sent.find((m) => (m.msg as R).t === "state")!.msg as R;
    expect(panelAccepts(live.state)).toBe(true);

    hub.onMessage(admin, { t: "snapshot_get" });
    const snap = sent.pop()!.msg as R;
    expect(snap.state).toEqual(toAdminState(m1Game(), "654321"));
    hub.close();
  });
});
