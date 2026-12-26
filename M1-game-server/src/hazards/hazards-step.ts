// M1-4 in the game loop (plan #23): one object that builds the parts of M1-4 (`ObstacleList`,
// `Penalties`, `Quakes`, the random obstacles) and gives the loop what it needs.
//
//   const hazards = createHazards({ params, plan, board });
//   deps.hazards = hazards.step;                // `HazardsStep` of `loop/tick.ts`
//   new AdminHandler({ ..., hazards: hazards.control });   // admin: obstacles and earthquake
//   // when the game goes back to the lobby `runTick` calls `hazards.step.clear`; the admin
//   // `reset` command calls `hazards.clear()` too.
//
// What happens in a tick of the running game (see `runTick`):
//   before the physics (`beforePhysics`): the earthquake events of the board start an earthquake
//     (`Quakes`); the players that fall because of it go to M3 as `falls` (one penalty each); the
//     players whose penalty ended in the last tick go to M3 as `standUp`.
//   after the physics (`update`, step 6): the falls that M3 reported start penalties; then the
//     earthquake, the obstacle list, the random obstacles and the penalties count one tick.
// Then the world is written: `penaltyTicks`, `obstacles`, `obstacleVersion`, `quake`.
//
// Time counts only while the game runs: `runTick` does not call these in a pause, and `Penalties`,
// `ObstacleList` and `Quakes` read the clock too. The clock is the phase of the world ("playing")
// unless the caller gives one (for example the real `Match`).

import type { HazardControl } from "../admin/admin.js";
import type { SeededRng } from "../loop/rng.js";
import type { HazardsStep } from "../loop/tick.js";
import type { ObstacleEntry, QuakeState, TickInput } from "../loop/types.js";
import type { WorldState } from "../state/world.js";
import { AHEAD_ROAD_MAX_M, AHEAD_TRIES_M, JUNCTION_POS } from "./estimates.js";
import type { BoardPort, ClockSource, HazardPlan, ObstacleType, ParamSource, Result, Rng } from "./estimates.js";
import { ObstacleList } from "./obstacles.js";
import { Penalties } from "./penalties.js";
import { Quakes } from "./quakes.js";
import { Roads, wholeRoad } from "./roads.js";
import { Spawner } from "./spawner.js";

export interface HazardsDeps {
  params: ParamSource;
  plan: HazardPlan;
  /** The link to the board (M2-4 `BoardLink`): it takes the vibrate command of the admin earthquake. */
  board: BoardPort;
  /** Random numbers for the random obstacles. Without it the seeded generator of the loop is used. */
  rng?: Rng;
  /** Whether somebody (a person or a bot) has this player number. Without it every number counts. */
  inGame?: (no: number) => boolean;
  /** Without it the clock runs while the phase of the world is "playing". */
  clock?: ClockSource;
}

export interface Hazards {
  step: HazardsStep;
  /** For the admin handler (`AdminDeps.hazards`). */
  control: HazardControl;
  /** For a new game: no obstacles, no penalties, no earthquake. */
  clear(world?: WorldState): void;
  readonly obstacles: ObstacleList;
  readonly penalties: Penalties;
  readonly quakes: Quakes;
}

function plain(r: { ok: true } | { ok: false; error: string }): Result {
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

export function createHazards(deps: HazardsDeps): Hazards {
  const { params } = deps;
  /** The world of the tick that runs now (set by every call of the loop). */
  let current: WorldState | null = null;
  const clock: ClockSource = deps.clock ?? {
    get clockRunning() {
      return current?.phase === "playing";
    },
  };

  const roads = new Roads(deps.plan);
  const obstacles = new ObstacleList({ params, clock });
  const penalties = new Penalties({ params, clock });
  /** A player is on the road when somebody has the place, the pose says so and no penalty is running. */
  const down = (no: number): boolean =>
    deps.inGame?.(no) === false || (current?.poses[no]?.fallen ?? true) || penalties.remainingTicks(no) > 0;
  const quakes = new Quakes({
    params,
    clock,
    plan: deps.plan,
    board: deps.board,
    // The index is the player number.
    players: () => (current?.poses ?? []).map((p, no) => ({ x: p.x, z: p.z, fallen: down(no) })),
    obstacles: {
      closeRoad: (segment, opts) => obstacles.closeRoad(segment, opts),
      add: (o) => obstacles.add(o),
      get items() {
        return obstacles.items;
      },
    },
    penalties: { onFall: (no) => penalties.onFall(no) },
  });
  const spawner = new Spawner({
    params,
    roads,
    obstacles,
    riders: () => (current?.poses ?? []).filter((_, no) => !down(no)).map((p) => ({ x: p.x, z: p.z })),
  });
  /** Players whose penalty ended in the last tick; they go to M3 in the next tick. */
  let standUp: number[] = [];

  /** Writes what M1-4 knows into the world, in the shapes of `loop/types.ts`. */
  function write(world: WorldState): void {
    for (let no = 0; no < world.penaltyTicks.length; no++) world.penaltyTicks[no] = penalties.remainingTicks(no);
    // `endTick` and the earthquake ticks of the world are ticks of `world.tick`: what is left is
    // counted from now (in the lists of M1-4 the ticks stand still in a pause, `world.tick` does not).
    world.obstacles = obstacles.items.map(
      (o): ObstacleEntry => ({
        id: o.id,
        type: o.type,
        segment: o.segment,
        lane: o.lane,
        pos: o.pos,
        ...(o.length === undefined ? {} : { length: o.length }),
        endTick: world.tick + (o.endTick - obstacles.ticks),
        source: o.source,
      }),
    );
    world.obstacleVersion = obstacles.version;
    const q = quakes.active;
    world.quake = q
      ? ({
          active: true,
          centerX: q.centerX,
          centerZ: q.centerZ,
          radius: q.radius,
          magnitude: q.magnitude,
          startTick: world.tick - (quakes.ticks - q.startTick),
          endTick: world.tick + (q.endTick - quakes.ticks),
        } satisfies QuakeState)
      : null;
  }

  function clear(world?: WorldState): void {
    obstacles.clear();
    penalties.clear();
    quakes.clear();
    standUp = [];
    const w = world ?? current;
    if (w) write(w);
  }

  /** Admin: an obstacle in front of a player, on the road that is nearest to the place `AHEAD_M` ahead (or to another place on the same line). */
  function obstacleAhead(player: number, type: ObstacleType): Result {
    const world = current;
    if (!world || !Number.isInteger(player) || player < 0 || player >= world.poses.length || down(player)) {
      return { ok: false, error: "unknown_player" };
    }
    const pose = world.poses[player]!;
    const heading = (pose.heading * Math.PI) / 180; // clockwise from north; north is -z
    // The place `AHEAD_M` ahead is on a road only when the player rides along a road. A player who is
    // crossing a block or leaves a store would get "unknown_road" every time, so nearer and further places
    // on the same line are tried too; the first one that is on a road wins.
    let road: ReturnType<Roads["nearest"]>;
    for (const ahead of AHEAD_TRIES_M) {
      const place = { x: pose.x + ahead * Math.sin(heading), z: pose.z - ahead * Math.cos(heading) };
      const found = roads.nearest(place);
      if (found && found.distance <= AHEAD_ROAD_MAX_M) {
        road = found;
        break;
      }
    }
    if (!road) return { ok: false, error: "unknown_road" };
    const lane = wholeRoad(type) ? 0 : roads.laneAt(road.side);
    // Beside a junction, never in it: exactly at an end it would fill the whole junction.
    const pos = Math.min(1 - JUNCTION_POS, Math.max(JUNCTION_POS, road.pos));
    return plain(obstacles.add({ type, segment: road.segment, lane, pos, source: "admin" }));
  }

  const control: HazardControl = {
    addObstacle: (o) => plain(obstacles.addObstacle(o)),
    removeObstacle: (id) => plain(obstacles.removeObstacle(id)),
    closeRoad: (segment) => plain(obstacles.closeRoad(segment)),
    obstacleAhead,
    quake: (mag, zone) => quakes.quake(mag, zone),
  };

  const step: HazardsStep = {
    beforePhysics(world: WorldState, input: TickInput) {
      current = world;
      for (const event of input.boardEvents) quakes.onBoardEvent(event);
      const falls = quakes.takeFalls();
      const up = standUp;
      standUp = [];
      write(world);
      return { falls, standUp: up };
    },

    update(world: WorldState, _input: TickInput, rng: SeededRng) {
      current = world;
      penalties.onFalls(world.lastFalls);
      quakes.tick();
      obstacles.tick();
      spawner.tick(deps.rng ?? { next: () => rng.nextFloat() });
      for (const request of penalties.tick()) standUp.push(request.player);
      write(world);
    },

    clear,

    // The clock stands still after the end, so the earthquake would stay on the board and the panel.
    gameOver(world: WorldState) {
      quakes.clear();
      write(world);
    },
  };

  return { step, control, clear, obstacles, penalties, quakes };
}
