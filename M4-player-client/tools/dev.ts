// Development server for a real phone (M4-3 skeleton, #45).
//
//   npm run dev                                   page on port 5173, server at localhost:8080 (M2)
//   npm run dev -- --replay                       full recording from the fake server of M4-2
//   npm run dev -- --port 5000
//   npm run dev -- --replay --lan 192.168.1.20      the address in the QR code, when the computer has more than one
//   npm run dev -- --fake                         no game server needed: a small server that follows
//                                                 contracts/messages.md answers (game code 123456)
//
// The terminal shows a QR code of the address (with the game code when it is known), so a phone
// joins by scanning it. The page is built again on every load, so a change shows after a reload. Everything the
// page does not have itself goes on to the server, so the phone talks to one address.
import { readFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { context } from "esbuild";
import { BUILD_OPTIONS, ROOT } from "./esbuild-options.ts";
import { attachFakePlayerServer, demoCode } from "../test/fake-server/fakeServer.ts";
import { ContractServer } from "../test/net/contract-server.ts";
import { phoneAddresses, phoneUrl, qrTerminal } from "./phone-address.ts";

const { values } = parseArgs({ options: {
  port: { type: "string", default: "5173" },
  server: { type: "string", default: "http://localhost:8080" },
  fake: { type: "boolean", default: false },
  replay: { type: "boolean", default: false },
  presentation: { type: "boolean", default: false },
  "delay-ms": { type: "string", default: "0" },
  loss: { type: "string", default: "0" },
  lan: { type: "string" },
} });
const port = Number(values.port);
const delayMs = Number(values["delay-ms"]);
const loss = Number(values.loss);
const replayAttribute = values.presentation ? 'data-replay="presentation"' : "data-replay";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError("--port must be 1–65535");
if (!Number.isFinite(delayMs) || delayMs < 0 || !Number.isFinite(loss) || loss < 0 || loss > 1) {
  throw new RangeError("Use --delay-ms >= 0 and --loss from 0 to 1");
}
if (values.fake && values.replay) throw new Error("Choose --fake or --replay");
// --fake: a small server that speaks the contract, for trying the page on a phone alone.
const fake = values.fake ? await ContractServer.start() : null;
const target = new URL(fake ? `http://127.0.0.1:${fake.port}` : values.server!);
const targetPort = Number(target.port || 80);

const ctx = await context({ ...BUILD_OPTIONS, outdir: "out", write: false, sourcemap: "inline" });
let files = new Map<string, { type: string; body: Uint8Array | string }>();
async function rebuild(): Promise<void> {
  const r = await ctx.rebuild();
  const next = new Map<string, { type: string; body: Uint8Array | string }>();
  const page = await readFile(join(ROOT, "index.html"), "utf8");
  next.set("/", { type: "text/html; charset=utf-8", body: values.replay ? page.replace("<html ", `<html ${replayAttribute} `) : page });
  for (const f of r.outputFiles ?? []) {
    const name = "/" + f.path.split(/[\\/]/).pop();
    next.set(name, { type: name.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8", body: f.contents });
  }
  files = next;
}
await rebuild();

const assets = new Map([
  ["/cilgin-kurye.svg", { file: join(ROOT, "assets", "cilgin-kurye.svg"), type: "image/svg+xml" }],
  ["/cilgin-kurye-192.png", { file: join(ROOT, "assets", "cilgin-kurye-192.png"), type: "image/png" }],
  ["/cilgin-kurye-512.png", { file: join(ROOT, "assets", "cilgin-kurye-512.png"), type: "image/png" }],
  ["/manifest.webmanifest", { file: join(ROOT, "manifest.webmanifest"), type: "application/manifest+json" }],
  ["/city_plan.json", { file: join(ROOT, "assets", "city_plan.json"), type: "application/json" }],
  ["/models/scooter.glb", { file: join(ROOT, "assets", "models", "scooter.glb"), type: "model/gltf-binary" }],
  ["/models/team_logos.png", { file: join(ROOT, "assets", "models", "team_logos.png"), type: "image/png" }],
]);
const server = createServer(async (req, res) => {
  const path = (req.url ?? "/").split("?")[0]!;
  try {
    if (path === "/" || path === "/index.html") await rebuild();
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end(String(err));
    return;
  }
  const file = files.get(path === "/index.html" ? "/" : path);
  if (file) {
    res.writeHead(200, { "Content-Type": file.type, "Cache-Control": "no-store" }).end(file.body);
    return;
  }
  const sound = /^\/models\/sounds\/[\w.-]+\.wav$/.test(path) ? { file: join(ROOT, "assets", path.slice(1)), type: "audio/wav" } : undefined;
  const asset = assets.get(path) ?? sound;
  if (asset) {
    try {
      const body = await readFile(asset.file);
      res.writeHead(200, { "Content-Type": asset.type }).end(body);
    } catch {
      res.writeHead(404).end();
    }
    return;
  }
  if (values.replay) return void res.writeHead(404).end();
  // Anything else comes from the game server.
  const up = request({ host: target.hostname, port: targetPort, path: req.url, method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on("error", () => res.writeHead(502).end("game server not reachable"));
  req.pipe(up);
});

// WebSocket: the upgrade request and then both directions go through unchanged.
if (values.replay) {
  attachFakePlayerServer(server, { delayMs, loss, presentation: values.presentation });
} else {
  server.on("upgrade", (req, socket, head) => {
    const up = connect(targetPort, target.hostname, () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      up.write(lines.join("\r\n") + "\r\n\r\n");
      if (head.length) up.write(head);
      socket.pipe(up).pipe(socket);
    });
    const end = () => { socket.destroy(); up.destroy(); };
    up.on("error", end);
    socket.on("error", end);
  });
}

if (process.send) process.once("disconnect", () => process.exit());
server.listen(port, "0.0.0.0", async () => {
  process.send?.("ready");
  console.log(`Phone page: http://localhost:${port}  (game server: ${values.replay ? "M4 replay" : fake ? "the small test server" : target.origin})`);
  // With a known game code the QR code also fills in the code on the join screen.
  const code = fake?.code ?? (values.replay ? demoCode : undefined);
  if (code) console.log(`  game code: ${code}`);
  const lan = phoneAddresses(networkInterfaces());
  for (const a of lan) console.log(`  on a phone in the same Wi-Fi: ${phoneUrl(a.address, port, code)}  (${a.name})`);
  const chosen = values.lan ?? lan[0]?.address;
  if (!chosen) {
    console.log("  No network address: connect this computer to the Wi-Fi of the phone (or to its hotspot).");
    return;
  }
  const url = phoneUrl(chosen, port, code);
  console.log(`\nScan with the phone camera (${url}):\n`);
  console.log(await qrTerminal(url));
  if (lan.length > 1 && !values.lan) console.log(`  The QR code shows the first address. For another one: npm run dev -- ${values.replay ? "--replay " : values.fake ? "--fake " : ""}--lan <address>`);
});
