// An earthquake that goes on when the game ends is over with the game: world, board and panel.
import { expect, it } from "vitest";
import { startGameServer } from "../src/game-server.js";

it.each(["the admin ends the game", "the time is over"])("ends the earthquake when %s", async (how) => {
  const s = await startGameServer({ port: 0, seed: 7, run: false, logDir: false, match: { countdownTicks: 3, gameTicks: 100 } });
  try {
    let id = 0;
    const cmd = (name: string, args: Record<string, unknown> = {}) =>
      s.queue.push({ t: "cmd", connId: -1, role: "admin", fields: { id: ++id, name, args }, droppable: false });
    const ticks = (n: number) => { for (let i = 0; i < n; i++) s.tick(); };
    cmd("start");
    ticks(10);
    cmd("quake", { mag: 8, zone: 4 });
    ticks(30);
    expect(s.world.quake?.active).toBe(true);
    if (how === "the admin ends the game") cmd("end");
    while (s.world.phase === "playing") s.tick();
    expect(s.world.phase).toBe("ended");
    expect(s.world.quake).toBeNull();
    expect(s.admin.hazards.quakes.active).toBeNull(); // the panel feed reads this one
  } finally {
    await s.close();
  }
});
