// M2-1: who may open the admin link. A page of another site may not, and with a PIN only the
// admin that knows it gets in; until then the admin that is there stays.
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { startM2Server, type M2Server } from "../src/server.js";
import { newAdminPin, samePin, sameSite } from "../src/session/adminAccess.js";
import { RecordingM1, TestLink, waitFor } from "./helpers.js";

const PIN = "K7PM42XR";
let server: M2Server;
let links: TestLink[] = [];
let taken: unknown[] = [];

async function start(adminPin?: string): Promise<void> {
  taken = [];
  server = await startM2Server({
    port: 0, publicHost: "127.0.0.1", events: new RecordingM1(), adminPin, onMessage: (_s, msg) => taken.push(msg),
  });
}

async function admin(): Promise<TestLink> {
  const l = await TestLink.open(server.port, "/ws/admin");
  links.push(l);
  return l;
}

/** True when the server accepts an admin link from a page of this origin. */
function opens(origin: string): Promise<boolean> {
  return new Promise((ok) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws/admin`, { origin });
    ws.on("open", () => { ws.close(); ok(true); });
    ws.on("error", () => ok(false));
  });
}

afterEach(async () => {
  links.forEach((l) => l.close());
  links = [];
  await server?.close();
});

describe("admin PIN", () => {
  it("the right PIN lets the admin in, and its messages go on", async () => {
    await start(PIN);
    const a = await admin();
    a.send({ t: "login", pin: ` ${PIN.toLowerCase()} ` });
    a.send({ t: "snapshot_get" });
    await waitFor(() => taken[0]);
    expect(taken).toEqual([{ t: "snapshot_get" }]);
    expect(server.registry.adminConn).not.toBeNull();
  });

  it("without the PIN no message gets through and the open admin page stays", async () => {
    await start(PIN);
    const good = await admin();
    good.send({ t: "login", pin: PIN });
    const conn = await waitFor(() => server.registry.adminConn ?? undefined);

    const command = { t: "cmd", id: 1, name: "end" };
    for (const first of [command, { t: "login", pin: "AAAAAAAA" }, { t: "login" }, { t: "login", pin: 5 }]) {
      const bad = await admin();
      bad.send(first);
      bad.send({ t: "login", pin: PIN }); // one try for each link
      bad.send(command);
      expect(await bad.next("error")).toEqual({ t: "error", reason: "bad_pin" });
      expect(await bad.closed()).toBe(4003);
    }
    expect(taken).toEqual([]);
    expect(good.closeCode).toBeNull();
    expect(server.registry.adminConn).toBe(conn);
  });

  it("a link that says nothing gets nothing and does not close the open page", async () => {
    await start(PIN);
    const good = await admin();
    good.send({ t: "login", pin: PIN });
    const conn = await waitFor(() => server.registry.adminConn ?? undefined);
    const silent = await admin();
    server.send(conn, { t: "event" });
    await good.next("event");
    expect(silent.messages).toEqual([]);
    expect(good.closeCode).toBeNull();
  });

  it("a second admin with the PIN takes over as before", async () => {
    await start(PIN);
    const a = await admin();
    a.send({ t: "login", pin: PIN });
    await waitFor(() => server.registry.adminConn ?? undefined);
    const b = await admin();
    b.send({ t: "login", pin: PIN });
    expect(await a.closed()).toBe(4001);
  });

  it("a server without a PIN lets everybody in, also a page that sends one", async () => {
    await start();
    const a = await admin();
    await waitFor(() => server.registry.adminConn ?? undefined);
    a.send({ t: "login", pin: "old" });
    a.send({ t: "snapshot_get" });
    await waitFor(() => taken[0]);
    expect(taken).toEqual([{ t: "snapshot_get" }]);
  });

  it("a new PIN is 8 clear characters and different each time", () => {
    const pins = new Set(Array.from({ length: 200 }, newAdminPin));
    expect(pins.size).toBe(200);
    for (const p of pins) expect(p).toMatch(/^[2-9A-HJ-NP-Z]{8}$/);
    expect(samePin(undefined, PIN)).toBe(false);
  });
});

describe("pages of another site", () => {
  it("may not open the admin link", async () => {
    await start();
    expect(await opens(`http://127.0.0.1:${server.port}`)).toBe(true);
    expect(await opens("http://localhost:4321")).toBe(true); // a demo page on this computer
    for (const origin of ["http://evil.example", "null", "http://127.0.0.1.evil.example"]) {
      expect(await opens(origin)).toBe(false);
    }
  });

  it("the address of the page is compared with the address it connects to", () => {
    expect(sameSite(undefined, "192.168.1.20:8080")).toBe(true);
    expect(sameSite("http://192.168.1.20:8080", "192.168.1.20:8080")).toBe(true);
    expect(sameSite("http://192.168.1.21:8080", "192.168.1.20:8080")).toBe(false);
    expect(sameSite("http://evil.example", undefined)).toBe(false);
  });
});
