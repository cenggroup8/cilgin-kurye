// Durum kurucu (M1-1, plan 3.5).
// Tick sonunda dünya durumundan dondurulmuş oyun durumu ve tahta durumu üretir.

import type {
  DeliveryState,
  MergedControl,
  NpcCar,
  ObstacleEntry,
  Phase,
  PlayerSlot,
  Pose,
  QuakeState,
  TeamQueueState,
  TeamScore,
} from "../loop/types.js";
import { isJunction } from "../hazards/estimates.js";
import type { WorldState } from "./world.js";
import { countdownNumber, TICK_RATE, MATCH_DURATION_TICKS } from "./world.js";

// ── Game state (M2 → phones and admin) ─────────────────────────────

export interface PlayerState {
  index: number;
  team: number;
  name: string;
  isBot: boolean;
  connected: boolean;
  pose: Readonly<Pose>;
  control: Readonly<MergedControl>;
  delivery: Readonly<DeliveryState>;
  penaltySeconds: number;
}

export interface GameState {
  readonly tick: number;
  readonly phase: Phase;
  readonly gameTimeSeconds: number;
  readonly remainingSeconds: number;
  readonly players: readonly Readonly<PlayerState>[];
  readonly scores: readonly Readonly<TeamScore>[];
  /** Package queue of each team (M1-3); empty outside a game. */
  readonly queues: readonly Readonly<TeamQueueState>[];
  readonly obstacles: readonly Readonly<ObstacleEntry>[];
  readonly obstacleVersion: number;
  readonly quake: Readonly<QuakeState> | null;
  readonly npcCars: readonly Readonly<NpcCar>[];
}

// ── Board state (M2 → LED board, WorldBoardState uyumlu) ──────────

export interface BoardPlayer {
  no: number;      // oyuncu slot index (0–7)
  team: number;
  tone: number;    // 0 = light, 1 = dark
  x: number;
  z: number;
  heading: number; // derece
  speed: number;
  inGame: boolean;
  fallen: boolean;
  carrying: boolean;
  bot: boolean;
  findMe: boolean;
}

export interface BoardDeliveryPoint {
  player: number;  // sahip oyuncu slot index
  x: number;
  z: number;
  delivered: boolean;
}

export interface BoardObstacle {
  segment: number;
  type: "heavy_traffic" | "road_work" | "accident" | "puddle";
  lane: number;
}

export interface BoardState {
  readonly phase: Phase;
  /** The number of the countdown while it runs (3, 2, 1, 0 for "go", as on the phones), else the seconds of the game. */
  readonly timeLeft_s: number;
  readonly players: readonly BoardPlayer[];
  readonly deliveries: readonly BoardDeliveryPoint[];
  readonly obstacles: readonly BoardObstacle[];
  readonly quake: { x: number; z: number; mag: number; ms: number } | null;
}

// ── Builder ────────────────────────────────────────────────────────

export function buildGameState(world: Readonly<WorldState>): GameState {
  const gameTimeSeconds = world.gameTimeTicks / TICK_RATE;
  const remainingSeconds = Math.max(0, (MATCH_DURATION_TICKS - world.gameTimeTicks) / TICK_RATE);

  const players: PlayerState[] = world.players.map((p, i) => ({
    index: p.index,
    team: p.team,
    name: p.name,
    isBot: p.isBot,
    connected: p.connected,
    pose: { ...world.poses[i]! },
    control: { ...world.controls[i]! },
    delivery: { ...world.deliveries[i]! },
    penaltySeconds: (world.penaltyTicks[i] ?? 0) / TICK_RATE,
  }));

  return {
    tick: world.tick,
    phase: world.phase,
    gameTimeSeconds,
    remainingSeconds,
    players,
    scores: world.scores.map((s) => ({ ...s })),
    queues: (world.queues ?? []).map((q) => ({ ...q })),
    obstacles: world.obstacles.map((o) => ({ ...o })),
    obstacleVersion: world.obstacleVersion,
    quake: world.quake ? { ...world.quake } : null,
    npcCars: world.npcCars.map((c) => ({ ...c })),
  };
}

/**
 * `stores`: the store of each team (index = team), metres. Before the game M3 has not placed the
 * motorcycles yet and every pose is (0, 0), so in the lobby and the countdown the board shows
 * each player at the store of the team, where the game starts.
 * `segments`: the roads of the city plan. The board draws whole roads, so an obstacle on a junction
 * goes to it as one entry for each road of that junction.
 */
export function buildBoardState(
  world: Readonly<WorldState>,
  stores: readonly { x: number; z: number }[] = [],
  segments: readonly { id: number; a: number; b: number }[] = [],
): BoardState {
  const waiting = world.phase === "lobby" || world.phase === "countdown";
  const placeOf = (pl: Readonly<PlayerSlot>) => (waiting ? stores[pl.team] : undefined) ?? world.poses[pl.index]!;
  const timeLeft_s =
    world.phase === "countdown"
      ? countdownNumber(world.countdownTicks)
      : Math.max(0, (MATCH_DURATION_TICKS - world.gameTimeTicks) / TICK_RATE);

  const players: BoardPlayer[] = world.players
    // An empty place is a bot without a name (createInitialWorld, syncWorld): not on the board.
    .filter((pl) => pl.name !== "" && (pl.connected || pl.isBot))
    .map((pl) => ({
      no: pl.index,
      team: pl.team,
      tone: pl.index % 2,
      x: placeOf(pl).x,
      z: placeOf(pl).z,
      heading: world.poses[pl.index]!.heading,
      speed: world.poses[pl.index]!.speed,
      inGame: pl.connected,
      fallen: world.poses[pl.index]!.fallen,
      carrying: world.deliveries[pl.index]!.hasPackage,
      bot: pl.isBot,
      findMe: world.deliveries[pl.index]!.findMeFlash,
    }));

  // Fix: map ile index al, sonra filtrele — filter sonrası i yanlış oluyordu
  const deliveries: BoardDeliveryPoint[] = world.deliveries
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.targetPoint >= 0)
    .map(({ d, i }) => ({
      player: i,
      x: d.compassTarget.x,
      z: d.compassTarget.z,
      delivered: false, // M1-3 teslimatı işaretler
    }));

  const obstacles: BoardObstacle[] = world.obstacles.flatMap((o) => {
    const road = isJunction(o) ? segments.find((s) => s.id === o.segment) : undefined;
    const node = road && (o.pos === 0 ? road.a : road.b);
    const roads = road ? segments.filter((s) => s.a === node || s.b === node).map((s) => s.id) : [o.segment];
    return roads.map((segment) => ({ segment, type: o.type, lane: o.lane }));
  });

  const quake = world.quake
    ? {
        x: world.quake.centerX,
        z: world.quake.centerZ,
        mag: world.quake.magnitude,
        ms: (world.tick - world.quake.startTick) * (1000 / TICK_RATE),
      }
    : null;

  return { phase: world.phase, timeLeft_s, players, deliveries, obstacles, quake };
}
