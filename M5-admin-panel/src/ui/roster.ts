import type { AdminState } from '../comm/protocol.ts';
import { TEAM_NAMES } from './format.ts';

// Who is in the game. The server always sends eight places; the empty ones have no name. A
// place is taken when it has a name: a person who joined, a bot of the match, or a person
// whose phone was lost (then `connected` is false). An older server does not send names; then
// every place counts as taken, as before.

export interface RosterPlayer {
  id: number;
  team: number;
  name: string;
  /** Played by a bot of the match. */
  bot: boolean;
  /** The phone is there (always true for a bot). */
  connected: boolean;
  fallen: boolean;
}

export function roster(state: AdminState | undefined): RosterPlayer[] {
  const out: RosterPlayer[] = [];
  for (const p of state?.players ?? []) {
    const name = p.name === undefined ? `Oyuncu ${p.id + 1}` : p.name.trim();
    if (name === '') continue;
    const bot = p.bot === true && p.connected !== false;
    out.push({ id: p.id, team: p.team, name, bot, connected: p.connected !== false, fallen: p.fallen });
  }
  return out;
}

/** People who joined with a phone (no bots), for the lobby. */
export function people(list: readonly RosterPlayer[]): RosterPlayer[] {
  return list.filter((p) => !p.bot);
}

/** Place number → the name of the player who is in it (empty places are not in the map). */
export function playerNames(state: AdminState | undefined): Map<number, string> {
  return new Map(roster(state).map((p) => [p.id, p.name]));
}

/** The name to show for a player; "Oyuncu N" (1-based) when the server has not told it. */
export function playerName(names: ReadonlyMap<number, string>, id: number): string {
  return names.get(id) ?? `Oyuncu ${id + 1}`;
}

export function teamName(team: number): string {
  return TEAM_NAMES[team] ?? `takım ${team + 1}`;
}

export interface RosterChange {
  kind: 'joined' | 'lost' | 'returned' | 'left';
  player: RosterPlayer;
}

/**
 * What changed between two rosters: a person who joined, whose phone was lost, who came back, or
 * who left the list. Bots that appear when the game starts are not news.
 */
export function rosterChanges(before: readonly RosterPlayer[], after: readonly RosterPlayer[]): RosterChange[] {
  const old = new Map(before.map((p) => [p.id, p]));
  const out: RosterChange[] = [];
  for (const p of after) {
    const was = old.get(p.id);
    if (p.bot) continue;
    if (!was || (was.bot && p.connected)) out.push({ kind: 'joined', player: p });
    else if (was.connected && !p.connected) out.push({ kind: 'lost', player: p });
    else if (!was.connected && p.connected) out.push({ kind: 'returned', player: p });
  }
  const now = new Set(after.map((p) => p.id));
  for (const p of before) if (!now.has(p.id) && !p.bot) out.push({ kind: 'left', player: p });
  return out;
}
