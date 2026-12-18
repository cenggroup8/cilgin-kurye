// Review note on #169: when the last phone leaves, M1 must hear an empty list once,
// or the panel keeps drawing that player's last ping, jitter and frame rate.
import { describe, expect, it } from "vitest";
import { attachBroadcast, type NetMeasure } from "../src/broadcast/broadcastHub.js";

describe("M2-3 network measurements to M1", () => {
  it("sends an empty list once after the last phone leaves, then stays quiet", () => {
    let conns = [{ connId: 7, playerNo: 0 }];
    const sent: any[] = [];
    const server = {
      registry: { playerConns: () => conns, adminConn: undefined } as any,
      send: (_c: number, msg: any) => sent.push(msg),
      sendRaw: () => {},
    };
    const rounds: NetMeasure[][] = [];
    const hub = attachBroadcast({ server, timers: false, toM1: (m) => rounds.push(m) });

    hub.pingRound(); // no answer yet: nothing to tell M1
    expect(rounds).toEqual([]);

    const ping = sent.filter((m) => m.t === "ping").at(-1);
    hub.onMessage({ role: "player", connId: 7 } as any, { t: "pong", id: ping.id, ct: Date.now(), fps: 60, last: -1 });
    hub.pingRound();
    expect(rounds.at(-1)!.map((m) => m.playerNo)).toEqual([0]);

    conns = []; // the last phone left
    hub.pingRound();
    expect(rounds.at(-1)).toEqual([]);
    const n = rounds.length;
    hub.pingRound();
    hub.pingRound();
    expect(rounds.length).toBe(n); // no more empty lists
  });
});
