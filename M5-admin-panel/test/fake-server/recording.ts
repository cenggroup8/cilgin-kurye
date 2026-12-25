// A recorded game for the fake server (M5-2, #49).
// The same seed always gives the same game, so a demo or a test looks the same every time.
// Positions follow the city plan of contracts/: a 6 × 6 grid of intersections, 100 m apart,
// x to the east and z to the south. Obstacles use the segment and lane numbers of contracts/README.md.

import type { TeamQueue } from '../../src/comm/protocol.ts';

export const GAME_SECONDS = 300;
export const TEAMS = 4;
export const PLAYER_COUNT = 8;
export const OBSTACLE_TYPES = ['heavy_traffic', 'road_work', 'accident', 'puddle'] as const;
const BLOCK_M = 100;

export type RecordedEvent =
  | { t: number; kind: 'delivery'; player: number; points: number; timeS: number; distanceM: number }
  | { t: number; kind: 'fall'; player: number }
  | { t: number; kind: 'obstacle_add'; id: number; type: string; segment: number; lane: number; pos: number }
  | { t: number; kind: 'obstacle_remove'; id: number }
  | { t: number; kind: 'quake'; mag: number; zone: number };

export interface RecordedPlayer {
  id: number;
  team: number;
  /** Intersections (row, column) that the player rides around, again and again. */
  loop: readonly (readonly [number, number])[];
  speedMps: number;
}

export interface Recording {
  seed: number;
  seconds: number;
  players: readonly RecordedPlayer[];
  npcCars: readonly RecordedPlayer[];
  events: readonly RecordedEvent[];
}

/** Small seeded random numbers (mulberry32), the same on every computer. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A rectangle of blocks starting at (r, c), as a closed loop of intersections. */
function rectangle(r: number, c: number, h: number, w: number): [number, number][] {
  return [[r, c], [r, c + w], [r + h, c + w], [r + h, c]];
}

export function makeRecording(seed = 396): Recording {
  const next = random(seed);
  const int = (n: number) => Math.floor(next() * n);
  // Team stores are in the four corners; each team rides near its corner.
  const corners: [number, number][] = [[0, 0], [0, 3], [3, 0], [3, 3]];
  const players = Array.from({ length: PLAYER_COUNT }, (_, id): RecordedPlayer => {
    const team = id % TEAMS;
    const r = corners[team][0] + int(2);
    const c = corners[team][1] + int(2);
    const h = Math.min(1 + int(2), 5 - r);
    const w = Math.min(1 + int(2), 5 - c);
    return { id, team, loop: rectangle(r, c, h, w), speedMps: 9 + next() * 4 };
  });
  const npcCars = Array.from({ length: 12 }, (_, id): RecordedPlayer =>
    ({ id, team: -1, loop: rectangle(int(4), int(4), 1 + int(1), 1 + int(1)), speedMps: 8 + next() * 4 }));

  const events: RecordedEvent[] = [];
  for (const { id } of players) {
    for (let t = 10 + next() * 20; t < GAME_SECONDS - 5; t += 20 + next() * 25) {
      const timeS = 15 + next() * 30;
      events.push({ t, kind: 'delivery', player: id, timeS, distanceM: timeS * (7 + next() * 3), points: 100 + Math.round(timeS * 2) });
    }
    for (let t = 30 + next() * 60; t < GAME_SECONDS; t += 60 + next() * 90) events.push({ t, kind: 'fall', player: id });
  }
  let obstacleId = 100;
  for (let t = 15; t < GAME_SECONDS - 20; t += 25 + next() * 20) {
    const id = obstacleId++;
    events.push({ t, kind: 'obstacle_add', id, type: OBSTACLE_TYPES[int(4)], segment: int(60), lane: int(5), pos: Number(next().toFixed(2)) });
    events.push({ t: t + 20 + next() * 30, kind: 'obstacle_remove', id });
  }
  events.push({ t: 150, kind: 'quake', mag: 6.5, zone: 4 });
  events.sort((a, b) => a.t - b.t);
  return { seed, seconds: GAME_SECONDS, players, npcCars, events };
}

// The package queue of a team (M1-3): the places and the packages at the start are those of M1.
// M1 brings a package every 60 s; the recorded couriers deliver faster, so here it is 15 s.
const QUEUE_SIZE = 5;
const QUEUE_START = 3;
const QUEUE_EVERY_S = 15;

/** The package queues of the four teams at a time of the recorded game. */
export function queuesAt(recording: Recording, seconds: number): TeamQueue[] {
  const arrived = Math.floor(seconds / QUEUE_EVERY_S);
  return Array.from({ length: TEAMS }, (_, team) => {
    const deliveries = recording.events.filter((e) => e.kind === 'delivery')
      .filter((e) => recording.players[e.player].team === team);
    // A package leaves the queue when the courier picks it up, `timeS` before the delivery.
    const changes = [
      ...Array.from({ length: arrived }, (_, k) => ({ t: (k + 1) * QUEUE_EVERY_S, step: 1 })),
      ...deliveries.map((e) => ({ t: Math.max(0, e.t - e.timeS), step: -1 })),
    ].filter((c) => c.t <= seconds).sort((a, b) => a.t - b.t || b.step - a.step);
    let waiting = QUEUE_START;
    let missed = 0;
    for (const { step } of changes) {
      if (step > 0 && waiting >= QUEUE_SIZE) missed++;
      else waiting += step; // below 0: a courier waits at the store for the next package
    }
    return {
      team,
      waiting: Math.max(0, waiting),
      size: QUEUE_SIZE,
      nextInSeconds: Math.ceil((arrived + 1) * QUEUE_EVERY_S - seconds),
      delivered: deliveries.filter((e) => e.t <= seconds).length,
      missed,
      total: QUEUE_START + Math.floor(recording.seconds / QUEUE_EVERY_S),
    };
  });
}

const LANE_M = 3.5;

export interface RoadPlace {
  x: number;
  z: number;
  /** Road segment under the rider and how far along it from node a (contracts/README.md). */
  segment: number;
  pos: number;
  /** Lane 1 or 2 in the direction of the segment, 3 or 4 the other way. */
  lane: number;
}

/**
 * Where a rider is after `metres` of its loop, on the right side of the road: `side` 1 is the
 * lane next to the centre line, 2 the lane at the side of the road.
 */
export function placeAt(rider: RecordedPlayer, metres: number, side: 1 | 2): RoadPlace {
  const corners = rider.loop.map(([r, c]) => ({ x: c * BLOCK_M, z: r * BLOCK_M }));
  const count = corners.length;
  // The way along each side of the loop, as a unit step.
  const ways = corners.map((p, i) => {
    const q = corners[(i + 1) % count];
    return { dx: Math.sign(q.x - p.x), dz: Math.sign(q.z - p.z) };
  });
  // Corners of the lane: moved to the right of the road that comes in and the road that goes out.
  const offset = (side - 0.5) * LANE_M;
  const lane = corners.map((p, i) => {
    const before = ways[(i + count - 1) % count];
    const after = ways[i];
    return { x: p.x - (before.dz + after.dz) * offset, z: p.z + (before.dx + after.dx) * offset };
  });
  const lengths = lane.map((p, i) => {
    const q = lane[(i + 1) % count];
    return Math.abs(q.x - p.x) + Math.abs(q.z - p.z);
  });
  const total = lengths.reduce((a, b) => a + b, 0);
  let d = ((metres % total) + total) % total;
  let i = 0;
  while (i < count - 1 && d > lengths[i]) d -= lengths[i++];
  const { dx, dz } = ways[i];
  const x = lane[i].x + dx * d;
  const z = lane[i].z + dz * d;

  const along = (dx !== 0 ? x : z) / BLOCK_M;
  const block = Math.min(4, Math.max(0, Math.floor(along)));
  const line = (dx !== 0 ? corners[i].z : corners[i].x) / BLOCK_M;
  return {
    x,
    z,
    segment: dx !== 0 ? 5 * line + block : 30 + 6 * block + line,
    pos: Math.min(1, Math.max(0, along - block)),
    lane: dx + dz > 0 ? side : side + 2,
  };
}
