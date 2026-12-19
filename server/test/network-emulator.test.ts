// The network emulator of M2-4 on the phone links of the game server: the admin's
// `net.<p>.<up|down>.<delay_ms|jitter_ms|loss_pct>` really delay or lose the messages of that phone.
import { afterEach, describe, expect, it } from "vitest";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer, type GameServer } from "../src/game-server.js";

let server: GameServer | null = null;
let links: TestLink[] = [];

afterEach(async () => {
  for (const l of links) l.close();
  links = [];
  await server?.close();
  server = null;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot() {
  server = await startGameServer({ port: 0, seed: 1, run: false });
  const s = server;
  const phone = await TestLink.open(s.m2.port);
  links.push(phone);
  await phone.hello("key-0", s.m2.gameCode.value, "P0");
  phone.send({ t: "join", team: 0 });
  await waitFor(() => {
    s.tick();
    return phone.messages.find((m) => m.t === "joined");
  });
  const panel = await TestLink.open(s.m2.port, "/ws/admin");
  links.push(panel);
  panel.send({ t: "snapshot_get" });
  await panel.next("snapshot");
  let id = 0;
  const set = async (name: string, value: number) => {
    const mine = ++id;
    panel.send({ t: "cmd", id: mine, name: "param_set", args: { name, value } });
    return (await waitFor(() => {
      s.tick();
      return panel.messages.find((m) => m.t === "reply" && m.id === mine);
    })) as { ok: boolean; error?: string };
  };
  const states = () => phone.messages.filter((m) => m.t === "state").length;
  return { s, phone, set, states };
}

describe("network emulator on the phone links", () => {
  it("the admin's delay holds the game states of that phone back", async () => {
    const g = await boot();
    expect(await g.set("net.0.down.delay_ms", 300)).toMatchObject({ ok: true });
    await sleep(50);
    const before = g.states();
    g.s.tick();
    await sleep(120);
    expect(g.states()).toBe(before);
    await waitFor(() => (g.states() > before ? true : undefined));
  });

  it("100 % loss loses the game states, but not the replies", async () => {
    const g = await boot();
    expect(await g.set("net.0.down.loss_pct", 100)).toMatchObject({ ok: true });
    await sleep(50);
    const before = g.states();
    for (let i = 0; i < 10; i++) g.s.tick();
    await sleep(100);
    expect(g.states()).toBe(before);
    expect(await g.set("net.0.down.loss_pct", 0)).toMatchObject({ ok: true });
    g.s.tick();
    await waitFor(() => (g.states() > before ? true : undefined));
  });
});
