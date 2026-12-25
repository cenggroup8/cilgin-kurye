/**
 * The real match and lobby (M1-2) in the game loop (step 3 of a tick).
 *
 * Until now the loop used `simpleMatch`, a stand-in that only knew the phases. This step
 * gives the joins, lost and returning players of the tick to `Match`, moves the match one
 * tick forward and copies the phase, the clocks and the roster into the world.
 *
 * Admin commands do not come here: M1-5 (`AdminHandler`) calls `match.start()` and the
 * others in step 2 of the same tick, through `matchControl()`.
 */

import type { MatchControl } from "../admin/admin.js";
import type { SeededRng } from "../loop/rng.js";
import type { MatchStep } from "../loop/tick.js";
import type { TickInput } from "../loop/types.js";
import type { WorldState } from "../state/world.js";
import { Match, type MatchEvent } from "./match.js";

export class RealMatchStep implements MatchStep {
  /** What the match said in the last tick (phase changes, bot took over, game over). */
  lastEvents: MatchEvent[] = [];

  constructor(readonly match: Match = new Match()) {}

  /** The countdown of a new game started in the last tick (not a countdown after a pause). */
  get newGame(): boolean {
    return this.lastEvents.some((e) => e.type === "phase" && e.from === "lobby" && e.to === "countdown");
  }

  update(world: WorldState, input: TickInput, _rng: SeededRng): void {
    // Answers of this tick only; the server sends them after the tick.
    world.joinAnswers = [];
    const returning = new Set(input.reconnects.map((r) => r.playerKey));
    for (const j of input.joins) {
      const r = this.match.join(j.playerKey, j.playerNo, j.name, j.team, returning);
      world.joinAnswers.push(r.ok ? { playerKey: j.playerKey, ok: true, team: j.team } : { playerKey: j.playerKey, ok: false });
    }
    for (const d of input.disconnects) this.match.lost(d.playerKey, d.left);
    for (const r of input.reconnects) this.match.returned(r.playerKey);

    this.lastEvents = this.match.tick(teamScores(world));
    syncWorld(world, this.match);
  }
}

/** `MatchControl` of M1-5 on top of the real match. `end` reads the team scores of the world. */
export function matchControl(match: Match, world: Readonly<WorldState>): MatchControl {
  return {
    get phase() {
      return match.phase;
    },
    start: (botCount) => match.start(botCount),
    setPerTeam: (places) => match.setPerTeam(places),
    pause: () => match.pause(),
    resume: () => match.resume(),
    end: () => match.end(teamScores(world)),
    reset: () => match.reset(),
  };
}

function teamScores(world: Readonly<WorldState>): number[] {
  const out: number[] = [];
  for (const s of world.scores) out[s.team] = s.score;
  return out;
}

/** Copies what the match owns into the world, so the rest of the tick and the state builder see it. */
export function syncWorld(world: WorldState, match: Match): void {
  world.phase = match.phase;
  world.gameTimeTicks = match.gameTimeTicks;
  world.countdownTicks = match.countdownTicksLeft;

  const byNo = new Map(match.roster.map((p) => [p.playerNo, p]));
  for (const slot of world.players) {
    const p = byNo.get(slot.index);
    if (!p) {
      // Empty place: as in `createInitialWorld`.
      slot.team = Math.floor(slot.index / 2);
      slot.name = "";
      slot.isBot = true;
      slot.connected = false;
      slot.playerKey = "";
      slot.disconnectTick = -1;
      continue;
    }
    slot.team = p.team;
    slot.name = p.name;
    slot.isBot = p.botControlled;
    slot.connected = p.connected;
    slot.playerKey = p.playerKey ?? "";
    slot.disconnectTick = p.lostTicks === null ? -1 : world.tick - p.lostTicks;
  }
}
