// M2-1: who may open the admin link. A page of another site may not.
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { startM2Server, type M2Server } from "../src/server.js";
import { sameSite } from "../src/session/adminAccess.js";
import { RecordingM1, TestLink, waitFor } from "./helpers.js";

let server: M2Server;
let taken: unknown[] = [];

async function start(): Promise<void> {
  taken = [];
  server = await startM2Server({
    port: 0, publicHost: "127.0.0.1", events: new RecordingM1(), onMessage: (_s, msg) => taken.push(msg),
  });
}

/** True when the server accepts an admin link from a page of this origin. */
function opens(origin: string): Promise<boolean> {
  return new Promise((ok) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws/admin`, { origin });
    ws.on("open", () => { ws.close(); ok(true); });
    ws.on("error", () => ok(false));
  });
}

afterEach(() => server?.close());

describe("the admin page", () => {
  it("opens without a login", async () => {
    await start();
    const link = await TestLink.open(server.port, "/ws/admin");
    link.send({ t: "snapshot_get" });
    await waitFor(() => taken[0]);
    expect(taken).toEqual([{ t: "snapshot_get" }]);
    link.close();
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
