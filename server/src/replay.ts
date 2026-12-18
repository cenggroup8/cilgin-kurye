// Plays a recorded game back on a game server that is not on the network (I2, #157).
//
// The recording (`GameLog`) has the seed and the input of every tick. A new server with the same
// seed and the same parts, given the same inputs one by one, comes to the same game: same
// scores, same motorcycles. Server settings that are not in the recording (the match times of
// `opts.match`) must be the same as in the live game.

import { parseRecording } from "../../M1-game-server/src/state/recorder.js";
import { startGameServer, type GameServer, type GameServerOptions } from "./game-server.js";

export async function replayGame(ndjson: string, opts: Omit<GameServerOptions, "seed" | "run" | "logDir"> = {}): Promise<GameServer> {
  const { header, entries } = parseRecording(ndjson);
  const server = await startGameServer({ port: 0, ...opts, seed: header.seed, run: false, logDir: false });
  for (const entry of entries) server.runInput(entry.input);
  return server;
}
