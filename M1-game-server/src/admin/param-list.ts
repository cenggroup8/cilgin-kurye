// The admin parameters of the whole game (M1-5).
// Names come from the groups of the admin page (v2.1 section 9.5).
// The minimum, maximum and start values are a PROPOSAL: the owner module
// corrects them when it writes its code. Change values here, not in the code
// that uses them.
//
// The minimum is the lowest value that makes sense (nothing negative). The maximum is generous:
// the admin may go far beyond a normal game, up to what the game can still do without breaking.
// Where a maximum is not round, there is a reason:
//   physics.top_speed_mps 60   a motorcycle moves 1 m in a substep (1/60 s) at 60 m/s; faster and it
//                              could pass through a 1 m barrier (M3 collide/shapes.ts, tunnel guard)
//   physics.npc_speed_mps 30   same guard for a car and a motorcycle that meet head on
//   physics.npc_count 200      the phone draws at most 256 cars (M4 scene/cars.ts)
//   obstacles.heavy_traffic.effect 1, *.far_chance 1, bot_skill 1, loss_pct 100, brightness 1
//                              a share or a level: more than 1 has no meaning
//   quake.duration_s 60        the vibrate command of the board takes at most 60 000 ms
//   board.max_ma 40000         the power supply of the board is 40 A; the board program takes up to 65 535

import type { ParamDef } from "./params.js";

export const PLAYERS = 8;
export const OBSTACLE_TYPES = ["heavy_traffic", "road_work", "accident", "puddle"] as const;
export type ObstacleType = (typeof OBSTACLE_TYPES)[number];

/**
 * Lane of an obstacle (contracts/README.md): 0 = the whole road.
 * 1 and 2 drive in the direction of the segment (h_r_c to the east, v_r_c to the south),
 * 3 and 4 the other way. 1 and 3 are next to the centre line.
 */
export const MAX_LANE = 4;

function game(): ParamDef[] {
  return [
    { name: "game.bots", group: "game", min: 0, max: 8, start: 8, integer: true, owner: "M1", label: "Bots that fill empty places at the start" },
    // A game for 4 at the start. Only in the lobby, and only while no team has more people (`Match.setPerTeam`).
    { name: "game.team_size", group: "game", min: 1, max: 2, start: 1, integer: true, owner: "M1", label: "Players in a team: 1 = a game for 4, 2 = a game for 8" },
    { name: "game.penalty_s", group: "game", min: 0, max: 300, start: 3, owner: "M1", label: "Penalty time after a fall (s)" },
    { name: "game.delivery_base", group: "game", min: 0, max: 100000, start: 100, integer: true, owner: "M1", label: "Base points of a delivery" },
    { name: "game.delivery_bonus", group: "game", min: 0, max: 10000, start: 2, owner: "M1", label: "Bonus points per second of expected travel time" },
    { name: "game.delivery_radius_m", group: "game", min: 1, max: 100, start: 4, owner: "M1", label: "Size of the delivery area (m)" },
    // Package queue of each team (M1-3): a new package every 60 s, at most 5 waiting, 3 at the start.
    // One courier delivers about 3 packages in 5 min, two about 6: with 60 s no queue is full for long.
    { name: "game.queue_size", group: "game", min: 1, max: 20, start: 5, integer: true, owner: "M1", label: "Packages that can wait in the queue of a team" },
    { name: "game.queue_start", group: "game", min: 0, max: 20, start: 3, integer: true, owner: "M1", label: "Packages in the queue at the start" },
    { name: "game.queue_every_s", group: "game", min: 5, max: 300, start: 60, owner: "M1", label: "A new package comes to every queue after this time (s)" },
    // The arrow makes finding the way too easy, so a game starts without it. The admin turns it on
    // for new players (panel, "Telefonda yön oku"). The phone (M4-1) only draws it.
    { name: "game.compass", group: "game", min: 0, max: 1, start: 0, integer: true, owner: "M1", label: "Arrow on the phones that points to the store or the delivery point (0 = off, 1 = on)" },
  ];
}

/**
 * How often an obstacle appears by itself at the start (per minute). With 40 s on the road about 11 of
 * them are in the city at the same time. Puddles and accidents take one lane and make the ride lively,
 * so they come more often; road work and heavy traffic fill the whole road.
 */
const OBSTACLE_RATE = { puddle: 6, accident: 5, road_work: 3, heavy_traffic: 3 } as const;

function obstacles(): ParamDef[] {
  return OBSTACLE_TYPES.flatMap((t): ParamDef[] => [
    { name: `obstacles.${t}.rate_per_min`, group: "obstacles", min: 0, max: 600, start: OBSTACLE_RATE[t], owner: "M1", label: `${t}: how often it appears by itself (per minute)` },
    { name: `obstacles.${t}.duration_s`, group: "obstacles", min: 5, max: 3600, start: 40, owner: "M1", label: `${t}: how long it stays (s)` },
  ]).concat(
    // What an obstacle does is given by its own parameter (#80): road work is a solid barrier,
    // the puddle uses physics.grip_puddle, the accident has a speed limit around it.
    { name: "obstacles.accident.speed_mps", group: "obstacles", min: 2, max: 60, start: 5, owner: "M3", label: "accident: top speed near the accident (m/s)" },
    // Heavy traffic: what it does belongs to the NPC traffic of M3-4 (more or slower cars).
    { name: "obstacles.heavy_traffic.effect", group: "obstacles", min: 0, max: 1, start: 0.5, owner: "M3", label: "heavy_traffic: more and slower NPC cars on the road (0–1)" },
  );
}

function players(): ParamDef[] {
  const out: ParamDef[] = [];
  for (let p = 0; p < PLAYERS; p++) {
    out.push(
      { name: `players.${p}.far_chance`, group: "players", min: 0, max: 1, start: 0.5, owner: "M1", label: `Player ${p}: chance of a far delivery point` },
      { name: `players.${p}.speed_factor`, group: "players", min: 0.5, max: 3, start: 1, owner: "M3", label: `Player ${p}: speed factor` },
    );
  }
  return out;
}

function physics(): ParamDef[] {
  return [
    { name: "physics.top_speed_mps", group: "physics", min: 5, max: 60, start: 35, owner: "M3", label: "Top speed of a motorcycle (m/s)" },
    { name: "physics.grip", group: "physics", min: 0.1, max: 5, start: 1, owner: "M3", label: "Grip on a normal road" },
    { name: "physics.grip_puddle", group: "physics", min: 0.05, max: 5, start: 0.4, owner: "M3", label: "Grip on a water puddle" },
    { name: "physics.fall_speed_mps", group: "physics", min: 1, max: 100, start: 6, owner: "M3", label: "Hit speed above which a motorcycle falls (m/s)" },
    { name: "physics.npc_count", group: "physics", min: 0, max: 200, start: 20, integer: true, owner: "M3", label: "Number of NPC cars" },
    { name: "physics.npc_speed_mps", group: "physics", min: 5, max: 30, start: 11, owner: "M3", label: "Speed of an NPC car on a free road (m/s)" },
    { name: "physics.npc_hit_stop_s", group: "physics", min: 0, max: 120, start: 2.5, owner: "M3", label: "Time an NPC car stops after a motorcycle hits it (s)" },
    { name: "physics.bot_skill", group: "physics", min: 0, max: 1, start: 0.5, owner: "M3", label: "Bot skill (0 weak – 1 strong)" },
  ];
}

function quake(): ParamDef[] {
  return [
    { name: "quake.strength", group: "quake", min: 0, max: 10, start: 1, owner: "M1", label: "Factor on the strength of every earthquake" },
    // A hit by hand is mostly 2 to 5. Every earthquake is a strong one, and 8 x 75 m reaches from the
    // centre of any zone to the furthest corner (589 m), so everybody feels it and falls.
    { name: "quake.min_magnitude", group: "quake", min: 0, max: 10, start: 8, owner: "M1", label: "Every earthquake is at least this strong (0–10)" },
    { name: "quake.radius_per_mag_m", group: "quake", min: 2, max: 100, start: 75, owner: "M1", label: "Radius of the earthquake area per strength step (m)" },
    { name: "quake.duration_s", group: "quake", min: 1, max: 60, start: 10, owner: "M1", label: "How long the earthquake lasts (s)" },
    { name: "quake.road_close_s", group: "quake", min: 5, max: 3600, start: 30, owner: "M1", label: "How long the road work from an earthquake stays (s)" },
    { name: "quake.fall_at", group: "quake", min: 0, max: 1, start: 0.8, owner: "M1", label: "When the motorcycles in the area fall, as a part of the earthquake (0 = at once)" },
    { name: "quake.hit_gap_s", group: "quake", min: 0, max: 120, start: 10, owner: "M1", label: "After an earthquake, hits on the board are ignored for this long (s)" },
    { name: "quake.grip", group: "quake", min: 0.05, max: 5, start: 0.5, owner: "M3", label: "Grip inside the earthquake area" },
  ];
}

/** Delay, jitter and loss for one up and one down queue (v2.1 section 6.5). */
function queues(prefix: string, group: "net" | "board", who: string): ParamDef[] {
  return (["up", "down"] as const).flatMap((dir): ParamDef[] => [
    { name: `${prefix}.${dir}.delay_ms`, group, min: 0, max: 10000, start: 0, integer: true, owner: "M2", label: `${who} ${dir}: added delay (ms)` },
    { name: `${prefix}.${dir}.jitter_ms`, group, min: 0, max: 5000, start: 0, integer: true, owner: "M2", label: `${who} ${dir}: jitter (ms)` },
    { name: `${prefix}.${dir}.loss_pct`, group, min: 0, max: 100, start: 0, owner: "M2", label: `${who} ${dir}: loss chance (%)` },
  ]);
}

function net(): ParamDef[] {
  const out: ParamDef[] = [];
  for (let p = 0; p < PLAYERS; p++) {
    out.push(...queues(`net.${p}`, "net", `Player ${p}`));
    out.push({ name: `net.${p}.fps_limit`, group: "net", min: 0, max: 120, start: 0, integer: true, owner: "M4", label: `Player ${p}: frame rate limit (0 = none)` });
  }
  return out;
}

function board(): ParamDef[] {
  return [
    ...queues("board", "board", "Board"),
    { name: "board.state_hz", group: "board", min: 10, max: 30, start: 30, integer: true, owner: "M2", label: "Board states per second" },
    { name: "board.brightness", group: "board", min: 0.1, max: 1, start: 0.5, owner: "M6", label: "LED brightness" },
    { name: "board.max_ma", group: "board", min: 1000, max: 40000, start: 8000, integer: true, owner: "M6", label: "LED power limit (mA)" },
    { name: "board.hit_sensor", group: "board", min: 0, max: 1, start: 1, integer: true, owner: "M6", label: "Hits on the board start an earthquake (0 = off, 1 = on)" },
  ];
}

export const PARAMS: readonly ParamDef[] = [
  ...game(),
  ...obstacles(),
  ...players(),
  ...physics(),
  ...quake(),
  ...net(),
  ...board(),
];
