import { expect, it } from "vitest";
import { MAX_OBSTACLES, OBSTACLE_TYPES } from "../../M1-game-server/src/hazards/estimates.js";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.js";
import { SeededRng } from "../../M1-game-server/src/loop/rng.js";
import { startGameServer } from "../src/game-server.js";

// An admin who clicks everywhere as fast as the link lets through, and one who puts every parameter at
// its end. Whatever comes in, the game goes on and stays a game.

async function setup(seed: number) {
  const server = await startGameServer({ port: 0, seed, run: false, logDir: false, match: { countdownTicks: 2 } });
  let id = 0;
  const send = (name: string, args: Record<string, unknown> = {}) =>
    server.queue.push({ t: "cmd", connId: 1, playerNo: undefined, fields: { id: ++id, name, args } } as never);
  const tick = () => {
    server.tick();
    const { obstacles, poses, npcCars, phase } = server.world;
    const places = obstacles.map((o) => `${o.type} ${o.segment} ${o.lane} ${o.lane === 0 && (o.pos === 0 || o.pos === 1) ? o.pos : ""}`);
    expect(new Set(places).size, "one of a type in a place").toBe(places.length);
    expect(places.length).toBeLessThanOrEqual(MAX_OBSTACLES);
    const numbers = [...poses.flatMap((p) => [p.x, p.z, p.heading, p.speed]), ...npcCars.flatMap((c) => [c.x, c.z, c.speed])];
    expect(numbers.every(Number.isFinite), `every pose is a number (${phase})`).toBe(true);
    // 500 m of city and a little grass around it: nobody is thrown out.
    if (phase === "playing") expect(poses.every((p) => Math.abs(p.x - 250) < 300 && Math.abs(p.z - 250) < 300)).toBe(true);
  };
  return { server, send, tick };
}

it.each([1, 2])("random commands, right and wrong, never stop the game (seed %i)", async (seed) => {
  const { server, send, tick } = await setup(seed);
  const rng = new SeededRng(seed);
  const int = (n: number) => Math.floor(rng.nextFloat() * n);
  const pick = <T>(list: readonly T[]) => list[int(list.length)]!;
  const junk = [Number.NaN, Infinity, -1, 1e308, "3", null, undefined, {}, [], true, 0.5, 60, "__proto__"];
  const commands: (() => void)[] = [
    () => send("obstacle_add", { type: pick(OBSTACLE_TYPES), segment: int(60), lane: int(5), pos: pick([0, 0.5, 1, rng.nextFloat()]), length: int(91) }),
    () => send("obstacle_ahead", { player: int(8), type: pick(OBSTACLE_TYPES) }),
    () => send("road_close", { segment: int(60) }),
    () => send("obstacle_remove", { id: int(300) }),
    () => send("quake", { mag: int(11), zone: int(10) - 1 }),
    () => {
      const p = pick(PARAMS);
      send("param_set", { name: p.name, value: pick([p.min, p.max, p.start]) });
    },
    () => send(pick(["obstacle_add", "road_close", "quake", "param_set", "constructor"]), Object.fromEntries(
      ["type", "segment", "lane", "pos", "length", "mag", "zone", "name", "value"].map((k) => [k, pick(junk)]))),
    () => send(pick(["start", "start", "start", "resume", "resume", "pause", "new_code", ...(int(20) ? [] : ["end", "reset", "param_reset"])])),
  ];
  try {
    for (let i = 0; i < 1500; i++) {
      for (let n = int(4); n > 0; n--) pick(commands)();
      tick();
    }
  } finally {
    await server.close();
  }
}, 30_000);

it.each(["min", "max"] as const)("a game with every parameter at its %s runs", async (end) => {
  const { server, send, tick } = await setup(3);
  try {
    for (const p of PARAMS) send("param_set", { name: p.name, value: p.name === "game.bots" ? 8 : p[end] });
    send("start");
    for (let i = 0; i < 1500; i++) {
      if (i % 300 === 5) send("quake", { mag: 10, zone: -1 });
      tick();
    }
    expect(server.world.phase).toBe("playing");
  } finally {
    await server.close();
  }
}, 30_000);
