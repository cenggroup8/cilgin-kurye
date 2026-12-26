// Bir tick'in 8 adımı (M1-1, plan 3.1).
// Sıra sabittir. Kural parçaları birbirini çağırmaz; sadece bu dosya sırayı bilir.

import type { AdminCommand } from "../admin/admin.js";
import type { SeededRng } from "./rng.js";
import type {
  BoardEvent,
  MergedControl,
  PhysicsOutput,
  PhysicsRequest,
  Pose,
  TickInput,
  TrafficOutput,
  TrafficRequest,
} from "./types.js";
import type { WorldState } from "../state/world.js";
import { MATCH_DURATION_TICKS, COUNTDOWN_TICKS } from "../state/world.js";
import { clearControls, mergeControls, ControlQueue, releaseControl } from "./merge-controls.js";
export { ControlQueue } from "./merge-controls.js";

// ── Paket arayüzleri (M1-2, M1-3, M1-4, M1-5 bağlanana kadar stub) ──

/** M1-5: admin komutları. */
export interface AdminStep {
  apply(cmds: readonly AdminCommand[], boardEvents: readonly BoardEvent[]): void;
}

/** M1-2: match and lobby. */
export interface MatchStep {
  update(world: WorldState, input: TickInput, rng: SeededRng): void;
  /**
   * Optional. True when the countdown of a new game started in the last `update`. The phase alone
   * does not show it when reset and start come in the same tick. Without it, the step from the
   * lobby to the countdown counts as a new game.
   */
  readonly newGame?: boolean;
}

/** M1-3 delivery and scoring. */
export interface DeliveryStep {
  update(world: WorldState, findMePlayers: Set<number>, rng: SeededRng): void;
}

/** M1-4: penalties, obstacles, earthquake. */
export interface HazardsStep {
  update(world: WorldState, input: TickInput, rng: SeededRng): void;
  /**
   * Optional. Called once in every tick of the running game, before M3 traffic and physics. It gives
   * the players that M1 drops in an earthquake (`falls`) and the players that stand up (`standUp`)
   * for the request to M3. Without it, `standUp` are the players whose penalty reaches 0 in this tick
   * (`world.penaltyTicks`) and `falls` is empty.
   */
  beforePhysics?(world: WorldState, input: TickInput, rng: SeededRng): { falls: number[]; standUp: number[] };
  /** Optional. Called when the game goes back to the lobby: no obstacles, penalties or earthquake. */
  clear?(world: WorldState): void;
  /** Optional. Called when the game ends: an earthquake that goes on ends with it. */
  gameOver?(world: WorldState): void;
}

/** M3 proxy: traffic + physics. */
export interface M3Proxy {
  traffic(req: TrafficRequest): TrafficOutput;
  physics(req: PhysicsRequest): PhysicsOutput;
  /**
   * Optional. A new game starts its countdown: everything of the last game goes and the players
   * stand at their stores. Returns their poses, so the phones show the start place in the countdown.
   */
  newGame?(): Pose[];
}

/** Callback after the state is frozen. */
export interface PostTickHook {
  afterTick(world: Readonly<WorldState>, input: TickInput): void;
}

// ── No-op stubs ────────────────────────────────────────────────────

export const noopAdmin: AdminStep = {
  apply() {},
};

export const noopMatch: MatchStep = {
  update() {},
};

/**
 * Sahte M1-2: admin komutlarıyla faz geçişi + geri sayım ve oyun saati.
 * Gerçek M1-2 (Match) bağlanana kadar döngü ve testler bunu kullanır.
 */
export const simpleMatch: MatchStep = {
  update(w: WorldState, input: TickInput) {
    // Admin komutlarıyla faz geçişi
    for (const cmd of input.adminCommands) {
      if (cmd.name === "start" && w.phase === "lobby") {
        w.phase = "countdown";
        w.countdownTicks = COUNTDOWN_TICKS;
      } else if (cmd.name === "pause" && w.phase === "playing") {
        w.phase = "paused";
      } else if (cmd.name === "resume" && w.phase === "paused") {
        w.phase = "playing";
      } else if (cmd.name === "end" && (w.phase === "playing" || w.phase === "paused")) {
        w.phase = "ended";
      }
    }

    // Geri sayım
    if (w.phase === "countdown") {
      w.countdownTicks--;
      if (w.countdownTicks <= 0) {
        w.phase = "playing";
        w.gameTimeTicks = 0;
      }
    } else if (w.phase === "playing") {
      // Oyun saati: geri sayımın bittiği tick'te ilerlemez (Match.tick gibi)
      w.gameTimeTicks++;
      if (w.gameTimeTicks >= MATCH_DURATION_TICKS) {
        w.phase = "ended";
      }
    }
  },
};

export const noopDelivery: DeliveryStep = {
  update() {},
};

export const noopHazards: HazardsStep = {
  update() {},
};

// ── Tick deps ──────────────────────────────────────────────────────

export interface TickDeps {
  admin: AdminStep;
  match: MatchStep;
  delivery: DeliveryStep;
  hazards: HazardsStep;
  m3: M3Proxy;
  hooks: PostTickHook[];
  /** Per-player FIFO control queue. When set, one control per tick per player (oldest first). */
  controlQueue?: ControlQueue;
}

// ── Tick ────────────────────────────────────────────────────────────

export function runTick(
  world: WorldState,
  input: TickInput,
  rng: SeededRng,
  deps: TickDeps,
): void {
  // Step 1: Take inputs (controls merged, one per tick when queued)
  const findMePlayers = mergeControls(world.controls, input.controls, input.findMe, deps.controlQueue);

  // Step 2: Admin commands and board events
  deps.admin.apply(input.adminCommands, input.boardEvents);

  // Step 3: Update game phase
  const phaseBefore = world.phase;
  deps.match.update(world, input, rng);
  // Back to the lobby by any way (reset, end of a test game): a new game starts clean.
  if (phaseBefore !== "lobby" && world.phase === "lobby") deps.hazards.clear?.(world);
  if (phaseBefore !== "ended" && world.phase === "ended") deps.hazards.gameOver?.(world);
  // A number may belong to another phone or bot now, and its `seq` starts again: with the old one
  // the controls of a new phone would be dropped until they pass it.
  if (deps.match.newGame ?? (phaseBefore === "lobby" && world.phase === "countdown")) {
    clearControls(world.controls, deps.controlQueue);
    const start = deps.m3.newGame?.();
    if (start) {
      for (let i = 0; i < start.length && i < world.poses.length; i++) world.poses[i] = start[i]!;
      world.npcCars = [];
    }
  }

  // A lost player: the last throttle must not drive the motorcycle on until a bot takes it.
  for (const p of world.players) {
    if (p.isBot || p.connected || p.playerKey === "") continue;
    const slot = world.controls[p.index]!;
    if (deps.controlQueue) deps.controlQueue.release(slot);
    else releaseControl(slot);
  }

  // Only advance game logic when playing
  if (world.phase === "playing") {
    // M1-4: earthquake events of the board, falls of the earthquake, players that stand up.
    // Before the traffic, so M3 sees the obstacle list of this tick.
    const hazardRequest = deps.hazards.beforePhysics?.(world, input, rng);

    // Step 4: M3 traffic (NPC cars, bot controls, travel times)
    const trafficReq: TrafficRequest = {
      tick: world.tick,
      obstacles: world.obstacles,
      players: world.players,
    };
    const trafficOut = deps.m3.traffic(trafficReq);
    world.npcCars = trafficOut.npcCars;
    world.travelTimes = trafficOut.travelTimes;

    // Inject bot controls
    for (const bc of trafficOut.botControls) {
      const slot = world.controls[bc.player];
      if (slot && bc.seq > slot.seq) {
        slot.seq = bc.seq;
        slot.throttle = bc.throttle;
        slot.brake = bc.brake;
        slot.steer = bc.steer;
      }
    }

    // Step 5: M3 physics (poses, collisions, falls)
    const standUp: number[] = hazardRequest ? hazardRequest.standUp : [];
    if (!hazardRequest) {
      for (let i = 0; i < world.penaltyTicks.length; i++) {
        if (world.penaltyTicks[i]! === 1) standUp.push(i); // will reach 0 this tick
      }
    }
    const physReq: PhysicsRequest = {
      controls: world.controls,
      obstacles: world.obstacles,
      quake: world.quake,
      standUp,
      falls: hazardRequest ? hazardRequest.falls : [],
    };
    const physOut = deps.m3.physics(physReq);
    for (let i = 0; i < physOut.poses.length && i < world.poses.length; i++) {
      world.poses[i] = physOut.poses[i]!;
    }

    // Falls → world.lastFalls so HazardsStep (M1-4) can process them
    world.lastFalls = physOut.falls;

    // Step 6: Rules (delivery, penalties, obstacles)
    deps.delivery.update(world, findMePlayers, rng);
    deps.hazards.update(world, input, rng);

  }

  // Step 7: hooks (state builder, recorder, metrics)
  world.tick++;
  for (const hook of deps.hooks) hook.afterTick(world, input);
}
