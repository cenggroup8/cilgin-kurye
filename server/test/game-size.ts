import type { GameServer } from "../src/game-server.js";

/** Makes the next game one for 8, like the "8 kişilik" button of the admin page. A server starts with a game for 4. */
export function gameForEight(server: GameServer): void {
  server.admin.params.set("game.team_size", 2);
  const done = server.match.setPerTeam(2);
  if (!done.ok) throw new Error(done.error);
}
