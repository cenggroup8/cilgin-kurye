// Development server for a real phone (M4-3 skeleton, #45).
//
//   npm run dev                                   page on port 5173, server at localhost:8080 (M2)
//   npm run demo:live                            M4 scenario slides and the single-player ride
//   npm run dev -- --replay                       single-player ride only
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
  port: { type: "string" },
  server: { type: "string", default: "http://localhost:8080" },
  fake: { type: "boolean", default: false },
  demo: { type: "boolean", default: false },
  replay: { type: "boolean", default: false },
  "delay-ms": { type: "string", default: "0" },
  loss: { type: "string", default: "0" },
  lan: { type: "string" },
} });
const port = Number(values.port ?? (values.demo ? 7004 : 5173));
const replay = values.demo || values.replay;
const delayMs = Number(values["delay-ms"]);
const loss = Number(values.loss);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError("--port must be 1–65535");
if (!Number.isFinite(delayMs) || delayMs < 0 || !Number.isFinite(loss) || loss < 0 || loss > 1) {
  throw new RangeError("Use --delay-ms >= 0 and --loss from 0 to 1");
}
if (values.fake && replay) throw new Error("Choose either --fake or the single-player ride");
// --fake: a small server that speaks the contract, for trying the page on a phone alone.
const fake = values.fake ? await ContractServer.start() : null;
const target = new URL(fake ? `http://127.0.0.1:${fake.port}` : values.server!);
const targetPort = Number(target.port || 80);
const code = fake?.code ?? (replay ? demoCode : undefined);
const lan = phoneAddresses(networkInterfaces());
const chosen = values.lan ?? lan[0]?.address;
const phone = chosen ? phoneUrl(chosen, port, code) : "";
const demo = values.demo ? await import("./demo/presentation.ts") : undefined;
let presentation: ReturnType<NonNullable<typeof demo>["startPresentation"]> | undefined;

const ctx = await context({ ...BUILD_OPTIONS, outdir: "out", write: false, sourcemap: "inline" });
let files = new Map<string, { type: string; body: Uint8Array | string }>();
async function rebuild(): Promise<void> {
  const r = await ctx.rebuild();
  const next = new Map<string, { type: string; body: Uint8Array | string }>();
  const page = await readFile(join(ROOT, "index.html"), "utf8");
  next.set("/", { type: "text/html; charset=utf-8", body: replay ? page.replace("<html ", "<html data-replay ") : page });
  for (const f of r.outputFiles ?? []) {
    const name = "/" + f.path.split(/[\\/]/).pop();
    next.set(name, { type: name.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8", body: f.contents });
  }
  files = next;
}
await rebuild();

const assets = new Map([
  ["/cilgin-kurye-192.png", { file: join(ROOT, "assets", "cilgin-kurye-192.png"), type: "image/png" }],
  ["/cilgin-kurye-512.png", { file: join(ROOT, "assets", "cilgin-kurye-512.png"), type: "image/png" }],
  ["/manifest.webmanifest", { file: join(ROOT, "manifest.webmanifest"), type: "application/manifest+json" }],
  ["/city_plan.json", { file: join(ROOT, "assets", "city_plan.json"), type: "application/json" }],
  ["/models/scooter.glb", { file: join(ROOT, "assets", "models", "scooter.glb"), type: "model/gltf-binary" }],
]);
const server = createServer(async (req, res) => {
  const path = (req.url ?? "/").split("?")[0]!;
  try {
    if (await presentation?.(path, res)) return;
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
  if (replay) return void res.writeHead(404).end();
  // Anything else comes from the game server.
  const up = request({ host: target.hostname, port: targetPort, path: req.url, method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on("error", () => res.writeHead(502).end("game server not reachable"));
  req.pipe(up);
});

// WebSocket: the upgrade request and then both directions go through unchanged.
if (replay) {
  attachFakePlayerServer(server, { delayMs, loss });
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

server.listen(port, "0.0.0.0", async () => {
  console.log(`Phone page: http://localhost:${port}  (game server: ${replay ? "M4 replay" : fake ? "the small test server" : target.origin})`);
  // With a known game code the QR code also fills in the code on the join screen.
  if (code) console.log(`  game code: ${code}`);

  for (const a of lan) console.log(`  on a phone in the same Wi-Fi: ${phoneUrl(a.address, port, code)}  (${a.name})`);
  if (demo) {
    presentation = demo.startPresentation(phone);
    const url = `http://localhost:${port}/demo`;
    console.log(`Sunum sayfası: ${url}\nKapatmak için Ctrl+C`);
    demo.openPresentation(url);
  }
  if (!phone) {
    console.log("  No network address: connect this computer to the Wi-Fi of the phone (or to its hotspot).");
    return;
  }
  console.log(`\nScan with the phone camera (${phone}):\n`);
  console.log(await qrTerminal(phone));
  if (lan.length > 1 && !values.lan) {
    const command = demo ? "demo:live" : values.replay ? "dev -- --replay" : values.fake ? "dev -- --fake" : "dev";
    const separator = command.includes(" -- ") ? " " : " -- ";
    console.log(`  To choose a different QR address: npm run ${command}${separator}--lan <address>`);
  }
});
