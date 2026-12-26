// The game log of the server (I2, #157).
//
// Two things, both from the M1 document (v2.1 M1 5.3 and 5.4, "State builder and recorder"):
// - The recording on disk: the seed and the input of every tick (controls, admin commands,
//   board events, joins). `replayFromNdjson` plays it back to the same game.
// - The event log for the admin: short lines such as "Maç başladı", sent live as `event` and
//   given back for `log_get` (contracts/messages.md).

import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PostTickHook } from "../../M1-game-server/src/loop/tick.js";
import type { TickInput } from "../../M1-game-server/src/loop/types.js";
import type { MatchEvent } from "../../M1-game-server/src/match/match.js";
import { StreamRecorder } from "../../M1-game-server/src/state/recorder.js";
import type { WorldState } from "../../M1-game-server/src/state/world.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
/** Already ignored by git (`M1-game-server/.gitignore`). */
export const DEFAULT_LOG_DIR = join(REPO, "M1-game-server", "logs");

/** Lines kept for `log_get`: a whole 5 minute game with room to spare. */
const MAX_EVENTS = 2000;

export interface LogEntry {
  time: number;
  message: string;
}

const PHASES: Record<string, string> = {
  lobby: "lobi",
  countdown: "geri sayım",
  playing: "oyun",
  paused: "duraklatıldı",
  ended: "bitti",
};
const TEAMS = ["Alelade", "Über Eats", "Götür", "Zigros Yemek"];

export interface GameLogOptions {
  seed: number;
  /** Folder of the recordings; `false` turns the recording off (tests). */
  dir?: string | false;
  /** Every new line also goes live to the admin page (M2-3 `hub.event`). */
  onEvent?: (entry: LogEntry) => void;
  now?: () => number;
}

export class GameLog {
  readonly file: string | null;
  private readonly events: LogEntry[] = [];
  private stream: WriteStream | null = null;
  private recorder: StreamRecorder | null = null;
  private readonly now: () => number;

  constructor(private readonly opts: GameLogOptions) {
    this.now = opts.now ?? Date.now;
    if (opts.dir === false) {
      this.file = null;
      return;
    }
    const dir = opts.dir ?? DEFAULT_LOG_DIR;
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, "-");
    this.file = join(dir, `game-${stamp}-seed${opts.seed}.ndjson`);
    try {
      mkdirSync(dir, { recursive: true });
    } catch (e) {
      this.recordingLost(e);
      return;
    }
    const stream = createWriteStream(this.file, { flags: "a" });
    // Without a listener Node throws the error and the whole server stops (a full disk, no rights).
    stream.on("error", (e) => this.recordingLost(e));
    this.stream = stream;
    this.recorder = new StreamRecorder(opts.seed, (line) => stream.write(line));
  }

  /** One line for the admin's event log. */
  add(message: string): void {
    const entry = { time: this.now(), message };
    this.events.push(entry);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    this.opts.onEvent?.(entry);
  }

  /** Answer to `log_get`: the lines after `since` (server time in ms). */
  since(since = -Infinity): LogEntry[] {
    return this.events.filter((e) => e.time > since);
  }

  /**
   * After each tick: write the tick to the recording and turn what happened into log lines.
   * `matchEvents` gives what the match said in this tick (`RealMatchStep.lastEvents`).
   */
  hook(matchEvents: () => readonly MatchEvent[]): PostTickHook {
    return {
      afterTick: (world: Readonly<WorldState>, input: TickInput) => {
        this.recorder?.afterTick(world, input);
        this.describe(world, input, matchEvents());
      },
    };
  }

  close(): Promise<void> {
    return new Promise((ok) => (this.stream ? this.stream.end(() => ok()) : ok()));
  }

  /** The recording is not worth the game: go on without it and tell the admin once. */
  private recordingLost(error: unknown): void {
    this.stream = null;
    this.recorder = null;
    const { code, message } = error as NodeJS.ErrnoException;
    this.add(`Oyun kaydı yazılamıyor (${code ?? message}), oyun kayıtsız sürüyor`);
  }

  private describe(world: Readonly<WorldState>, input: TickInput, events: readonly MatchEvent[]): void {
    for (const a of world.joinAnswers) {
      const slot = world.players.find((p) => p.playerKey === a.playerKey);
      const name = slot?.name || "Bir oyuncu";
      if (a.ok) this.add(`${name} ${TEAMS[a.team ?? 0] ?? "?"} takımına katıldı`);
      else this.add(`${name} katılamadı (takım dolu ya da oyun lobide değil)`);
    }
    for (const d of input.disconnects) this.add(`${this.nameOf(world, d.playerKey)} ${d.left ? "oyundan çıktı" : "bağlantısı koptu"}`);
    for (const r of input.reconnects) this.add(`${this.nameOf(world, r.playerKey)} geri döndü`);
    for (const e of events) {
      if (e.type === "phase") this.add(`Aşama: ${PHASES[e.from] ?? e.from} → ${PHASES[e.to] ?? e.to}`);
      else if (e.type === "bot_took_over") this.add(`Oyuncu ${e.playerNo + 1} dönmedi, motorunu bot sürüyor`);
      else if (e.type === "player_back") this.add(`Oyuncu ${e.playerNo + 1} geri döndü${e.fromBot ? ", botu bıraktı" : ""}`);
      else if (e.type === "player_removed") this.add(`${e.name || "Bir oyuncu"} ayrıldı, yeri boşaldı`);
      else if (e.type === "game_over") {
        const teams = e.winners.map((t) => TEAMS[t] ?? String(t)).join(", ");
        this.add(e.draw ? `Oyun bitti: berabere (${teams})` : `Oyun bitti: kazanan ${teams}`);
      }
    }
    for (const b of input.boardEvents) {
      this.add(`Tahta: ${b.source === "hand" ? "vuruş" : "motor"}, güç ${b.magnitude.toFixed(1)}, bölge ${b.zone}`);
    }
  }

  private nameOf(world: Readonly<WorldState>, playerKey: string): string {
    return world.players.find((p) => p.playerKey === playerKey)?.name || "Bir oyuncu";
  }
}
