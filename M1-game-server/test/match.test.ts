import { describe, expect, it } from "vitest";
import { Match, type MatchEvent } from "../src/match/match.js";

// Short times so the tests stay readable: 3-tick countdown, 20-tick game, 5-tick wait.
const SHORT = { countdownTicks: 3, gameTicks: 20, lostWaitTicks: 5 };
const NO_SCORES = [0, 0, 0, 0];

function run(m: Match, ticks: number, scores: number[] = NO_SCORES): MatchEvent[] {
  const out: MatchEvent[] = [];
  for (let i = 0; i < ticks; i++) out.push(...m.tick(scores));
  return out;
}

function started(bots = 0): Match {
  const m = new Match(SHORT);
  m.join("human-a", 0, "Ayşe", 0);
  m.start(bots);
  return m;
}

describe("lobby", () => {
  it("at most 2 players in a team and 8 in total", () => {
    const m = new Match(SHORT);
    expect(m.join("a", 0, "A", 0)).toEqual({ ok: true });
    expect(m.join("b", 1, "B", 0)).toEqual({ ok: true });
    expect(m.join("c", 2, "C", 0)).toEqual({ ok: false, error: "team_full" });
    for (let i = 0; i < 6; i++) expect(m.join(`p${i}`, 2 + i, "P", 1 + Math.floor(i / 2))).toEqual({ ok: true });
    expect(m.roster).toHaveLength(8);
    expect(m.join("ninth", 7, "N", 3)).toEqual({ ok: false, error: "number_taken" });
    expect(m.join("x", 0, "X", 4)).toEqual({ ok: false, error: "bad_team" });
  });

  it("a game for 4: one place in a team, and one bot for each empty team", () => {
    const m = new Match(SHORT);
    expect(m.setPerTeam(1)).toEqual({ ok: true });
    expect(m.join("a", 0, "A", 0)).toEqual({ ok: true });
    expect(m.join("b", 1, "B", 0)).toEqual({ ok: false, error: "team_full" });
    expect(m.join("b", 1, "B", 2)).toEqual({ ok: true });
    m.start(8);
    expect(m.roster.map((p) => [p.team, p.human]).sort()).toEqual([[0, true], [1, false], [2, true], [3, false]]);
    // It stays for the next game, and with 2 places the bots fill up to 8.
    expect(m.setPerTeam(2)).toEqual({ ok: false, error: "not_in_lobby" });
    m.reset();
    expect(m.perTeam).toBe(1);
    expect(m.setPerTeam(2)).toEqual({ ok: true });
    expect(m.join("c", 2, "C", 0)).toEqual({ ok: true });
    m.start(8);
    expect(m.roster).toHaveLength(8);
    for (let t = 0; t < 4; t++) expect(m.roster.filter((p) => p.team === t)).toHaveLength(2);
  });

  it("a team with two people keeps the game at 8: nobody is thrown out", () => {
    const m = new Match(SHORT);
    m.join("a", 0, "A", 0);
    m.join("b", 1, "B", 0);
    expect(m.setPerTeam(1)).toEqual({ ok: false, error: "team_too_big" });
    expect(m.perTeam).toBe(2);
    m.join("b", 1, "B", 1);
    expect(m.setPerTeam(1)).toEqual({ ok: true });
    for (const bad of [0, 3, 1.5, Number.NaN]) expect(m.setPerTeam(bad)).toEqual({ ok: false, error: "bad_team_size" });
  });

  it("a player can change team while there is room", () => {
    const m = new Match(SHORT);
    m.join("a", 0, "A", 0);
    expect(m.join("a", 0, "A", 2)).toEqual({ ok: true });
    expect(m.roster[0]).toMatchObject({ playerNo: 0, team: 2 });
  });

  it("the player number comes from M2, not from M1", () => {
    const m = new Match(SHORT);
    // M2 gave 0 to a phone that has not joined yet, so the first to join is number 1.
    expect(m.join("b", 1, "B", 0)).toEqual({ ok: true });
    expect(m.join("a", 0, "A", 1)).toEqual({ ok: true });
    expect(m.roster.map((p) => [p.playerNo, p.playerKey])).toEqual([[0, "a"], [1, "b"]]);
  });

  it("a number that another player has, or one outside 0–7, is refused", () => {
    const m = new Match(SHORT);
    m.join("a", 3, "A", 0);
    expect(m.join("b", 3, "B", 1)).toEqual({ ok: false, error: "number_taken" });
    expect(m.join("b", 8, "B", 1)).toEqual({ ok: false, error: "bad_player" });
    expect(m.join("b", -1, "B", 1)).toEqual({ ok: false, error: "bad_player" });
    expect(m.join("b", 1.5, "B", 1)).toEqual({ ok: false, error: "bad_player" });
    expect(m.roster).toHaveLength(1);
  });

  it("the same key with a new number from M2 moves to that number", () => {
    const m = new Match(SHORT);
    m.join("a", 3, "A", 0);
    expect(m.join("a", 1, "A", 0)).toEqual({ ok: true });
    expect(m.roster).toEqual([expect.objectContaining({ playerKey: "a", playerNo: 1, team: 0 })]);
  });

  it("start fills empty places with the number of bots the admin chose", () => {
    const m = new Match(SHORT);
    m.join("a", 0, "A", 0);
    m.start(3);
    // Bots take numbers from the top, so humans that M2 numbered from 0 up keep theirs.
    expect(m.roster.map((p) => [p.playerNo, p.team, p.human])).toEqual([
      [0, 0, true],
      [5, 3, false],
      [6, 2, false],
      [7, 1, false],
    ]);
  });

  it("bots never go over 2 per team or 8 in total", () => {
    const m = new Match(SHORT);
    m.join("a", 0, "A", 0);
    m.start(8);
    expect(m.roster).toHaveLength(8);
    for (let t = 0; t < 4; t++) expect(m.roster.filter((p) => p.team === t)).toHaveLength(2);
  });

  it("a game starts with one human player", () => {
    const m = started(0);
    expect(m.phase).toBe("countdown");
    run(m, 3);
    expect(m.phase).toBe("playing");
  });

  it("no join after the start", () => {
    const m = started();
    expect(m.join("late", 1, "L", 1)).toEqual({ ok: false, error: "not_in_lobby" });
  });
});

describe("phases", () => {
  it("lobby → countdown → playing → ended when the time runs out", () => {
    const m = started();
    const events = run(m, 3 + 20, [0, 4, 0, 0]);
    expect(events.filter((e) => e.type === "phase")).toEqual([
      { type: "phase", from: "lobby", to: "countdown" },
      { type: "phase", from: "countdown", to: "playing" },
      { type: "phase", from: "playing", to: "ended" },
    ]);
    expect(m.phase).toBe("ended");
    expect(m.timeLeftTicks).toBe(0);
  });

  it("nobody moves in the countdown", () => {
    const m = started();
    expect(m.canMove).toBe(false);
    run(m, 2);
    expect(m.canMove).toBe(false);
    run(m, 1);
    expect(m.canMove).toBe(true);
  });

  it("the team with the most points wins", () => {
    const m = started(3);
    run(m, 3 + 20, [5, 9, 2, 0]);
    expect(m.winners).toEqual([1]);
  });

  it("equal points end in a draw between those teams only", () => {
    const m = started(3);
    const events = run(m, 3 + 20, [7, 2, 7, 1]);
    expect(m.winners).toEqual([0, 2]);
    expect(events.at(-1)).toEqual({ type: "game_over", winners: [0, 2], draw: true });
  });

  it("the admin can end the game early", () => {
    const m = started(1);
    run(m, 3 + 5);
    expect(m.end([0, 3, 0, 0])).toEqual({ ok: true });
    expect(m.phase).toBe("ended");
    expect(m.winners).toEqual([1]);
    expect(m.end(NO_SCORES)).toEqual({ ok: false, error: "not_running" });
  });

  it("reset goes back to the lobby; bots leave, humans stay", () => {
    const m = started(2);
    run(m, 3 + 20);
    m.reset();
    expect(m.phase).toBe("lobby");
    expect(m.roster.map((p) => p.playerKey)).toEqual(["human-a"]);
    expect(m.gameTimeTicks).toBe(0);
    expect(m.winners).toEqual([]);
  });
});

describe("pause", () => {
  it("everything stops during a pause: game time and the wait of a lost player", () => {
    const m = started();
    run(m, 3 + 4);
    m.lost("human-a");
    run(m, 2);
    expect(m.pause()).toEqual({ ok: true });
    expect(m.clockRunning).toBe(false);
    run(m, 50);
    expect(m.gameTimeTicks).toBe(6);
    expect(m.roster[0]).toMatchObject({ lostTicks: 2, botControlled: false });
    m.resume();
    expect(m.phase).toBe("playing");
    expect(m.clockRunning).toBe(true);
    run(m, 1);
    expect(m.gameTimeTicks).toBe(7);
  });

  it("a pause in the countdown starts the countdown again on resume", () => {
    const m = started();
    run(m, 2);
    expect(m.countdownTicksLeft).toBe(1);
    m.pause();
    m.resume();
    expect(m.phase).toBe("countdown");
    expect(m.countdownTicksLeft).toBe(3);
    run(m, 2);
    expect(m.phase).toBe("countdown");
    run(m, 1);
    expect(m.phase).toBe("playing");
  });

  it("pause and resume only where they make sense", () => {
    const m = new Match(SHORT);
    expect(m.pause()).toEqual({ ok: false, error: "cannot_pause" });
    expect(m.resume()).toEqual({ ok: false, error: "not_paused" });
  });
});

describe("a player that is not here in the lobby", () => {
  function five(): Match {
    const m = new Match(SHORT);
    ["a", "b", "c", "d"].forEach((k, i) => m.join(k, i, k, i));
    m.join("e", 4, "e", 0);
    return m;
  }
  const gone = { type: "player_removed", playerNo: 4, playerKey: "e", name: "e" };

  it("pressed leave: the place is free in the same tick, and the game can go to 4", () => {
    const m = five();
    expect(m.setPerTeam(1)).toEqual({ ok: false, error: "team_too_big" });
    m.lost("e", true);
    expect(run(m, 1)).toEqual([gone]);
    expect(m.setPerTeam(1)).toEqual({ ok: true });
  });

  it("pressed leave in a game: the place stays, like a lost link", () => {
    const m = started();
    run(m, 4);
    m.lost("human-a", true);
    run(m, 1);
    expect(m.roster[0]).toMatchObject({ connected: false, botControlled: false });
  });

  it("only lost the link: going to 4 frees that place at once, but not one that is needed by nobody", () => {
    const m = five();
    m.lost("e");
    m.lost("d");
    expect(m.setPerTeam(1)).toEqual({ ok: true });
    expect(run(m, 1)).toEqual([gone]);
    expect(m.roster.map((p) => p.playerKey)).toEqual(["a", "b", "c", "d"]);
  });

  it("a new player gets the place of one that is away in a full team, but not of one that comes back now", () => {
    const m = five();
    m.lost("e");
    expect(m.join("f", 5, "f", 0, new Set(["e"]))).toEqual({ ok: false, error: "team_full" });
    expect(m.join("f", 5, "f", 0)).toEqual({ ok: true });
    expect(run(m, 1)).toEqual([gone]);
    expect(m.roster.filter((p) => p.team === 0).map((p) => p.playerKey)).toEqual(["a", "f"]);
  });
});

describe("lost players", () => {
  it("back before 30 s: the player rides on, no bot took over", () => {
    const m = started();
    run(m, 3);
    m.lost("human-a");
    run(m, 4);
    expect(m.roster[0].botControlled).toBe(false);
    m.returned("human-a");
    const events = run(m, 1);
    expect(events).toContainEqual({ type: "player_back", playerNo: 0, fromBot: false });
    expect(m.roster[0]).toMatchObject({ connected: true, botControlled: false, lostTicks: null });
  });

  it("after 30 s a bot takes over; coming back later gives the motorcycle back", () => {
    const m = started();
    run(m, 3);
    m.lost("human-a");
    const events = run(m, 5);
    expect(events).toContainEqual({ type: "bot_took_over", playerNo: 0 });
    expect(m.roster[0].botControlled).toBe(true);
    m.returned("human-a");
    expect(run(m, 1)).toContainEqual({ type: "player_back", playerNo: 0, fromBot: true });
    expect(m.roster[0]).toMatchObject({ connected: true, botControlled: false, playerNo: 0, team: 0 });
  });

  it("in the lobby the place becomes free after the wait, so another phone can have it", () => {
    const m = new Match(SHORT);
    m.join("human-a", 0, "Ayşe", 1);
    m.join("human-b", 1, "Berk", 1);
    m.lost("human-a");
    expect(run(m, 4)).toEqual([]);
    expect(m.roster).toHaveLength(2);
    expect(run(m, 1)).toEqual([{ type: "player_removed", playerNo: 0, playerKey: "human-a", name: "Ayşe" }]);
    expect(m.roster.map((p) => p.playerKey)).toEqual(["human-b"]);
    expect(m.join("human-c", 0, "Can", 1)).toEqual({ ok: true });
  });

  it("back in the lobby before the wait is over: the place and the team stay", () => {
    const m = new Match(SHORT);
    m.join("human-a", 0, "Ayşe", 1);
    m.lost("human-a");
    run(m, 4);
    m.returned("human-a");
    run(m, 50);
    expect(m.roster).toMatchObject([{ playerKey: "human-a", team: 1, connected: true }]);
  });

  it("reset frees the places of the players that are away", () => {
    const m = new Match(SHORT);
    m.join("human-a", 0, "Ayşe", 0);
    m.join("human-b", 1, "Berk", 1);
    m.start(0);
    run(m, 3);
    m.lost("human-b");
    run(m, 2);
    expect(m.roster).toHaveLength(2); // in the game the place is kept
    m.reset();
    expect(run(m, 1)).toContainEqual({ type: "player_removed", playerNo: 1, playerKey: "human-b", name: "Berk" });
    expect(m.roster.map((p) => p.playerKey)).toEqual(["human-a"]);
  });

  it("a player that comes back in the tick of the reset keeps the place", () => {
    const m = new Match(SHORT);
    m.join("human-a", 0, "Ayşe", 0);
    m.start(0);
    run(m, 3);
    m.lost("human-a");
    run(m, 1);
    m.reset(); // step 2 of the tick
    m.returned("human-a"); // step 3
    run(m, 50);
    expect(m.roster).toMatchObject([{ playerKey: "human-a", connected: true, lostTicks: null }]);
  });

  it("reset and start in one tick: the player that is away is in the new game", () => {
    const m = new Match(SHORT);
    m.join("human-a", 0, "Ayşe", 0);
    m.join("human-b", 1, "Berk", 1);
    m.start(0);
    run(m, 3);
    m.lost("human-b");
    run(m, 1);
    m.reset();
    m.start(0);
    run(m, 2);
    expect(m.roster).toHaveLength(2);
    m.returned("human-b");
    run(m, 1);
    expect(m.roster[1]).toMatchObject({ connected: true, botControlled: false });
  });

  it("an unknown key coming back changes nothing", () => {
    const m = started();
    m.returned("stranger");
    expect(m.roster).toHaveLength(1);
  });
});

describe("same inputs, same match", () => {
  it("two runs of the same script give the same state", () => {
    const script = (m: Match) => {
      m.join("a", 0, "A", 0);
      m.join("b", 1, "B", 1);
      m.start(4);
      run(m, 5);
      m.lost("b");
      m.pause();
      run(m, 10);
      m.resume();
      run(m, 20, [1, 2, 2, 0]);
      return JSON.stringify({ phase: m.phase, roster: m.roster, winners: m.winners, t: m.gameTimeTicks });
    };
    expect(script(new Match(SHORT))).toBe(script(new Match(SHORT)));
  });

  it("the default times are the ones in the document", () => {
    const m = new Match();
    expect(m.config).toEqual({ countdownTicks: 180, gameTicks: 9000, lostWaitTicks: 900 });
    expect(() => new Match({ gameTicks: 9001 })).toThrow();
  });
});
