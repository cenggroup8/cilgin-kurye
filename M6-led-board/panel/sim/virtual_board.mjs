// Virtual board in the browser (I10, B plan of #28). No packages needed, Node.js 20+.
//
//   node virtual_board.mjs [--http 8090] [--host 127.0.0.1] [--port 47100]
//
// Builds and starts build/virtual_board (the panel's server-mode code on the PC), which
// finds the game server like the real board. Open http://localhost:8090 (or this
// computer's address from another device): the 1050 LEDs of the uncut board at their real
// places. Click on the board for a hand hit; the motors shake the picture.

import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const httpPort = Number(arg("http", 8090));
const host = arg("host", "127.0.0.1");
const boardPort = arg("port", "47100");

const make = spawnSync("make", ["-s"], { cwd: here, stdio: "inherit" });
if (make.status !== 0) {
  console.error("derleme başarısız (make ve bir C++ derleyicisi gerekli)");
  process.exit(1);
}

const board = spawn(join(here, "build/virtual_board"), ["--host", host, "--port", boardPort], {
  stdio: ["pipe", "pipe", "inherit"],
});
board.on("exit", (code) => {
  console.error(`sanal tahta programı durdu (${code})`);
  process.exit(1);
});

let leds = [];
let frame = "";
let status = { link: "searching", phase: -1 };
const clients = new Set();
const send = (event, data) => {
  const msg = `event: ${event}\ndata: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
};

createInterface({ input: board.stdout }).on("line", (line) => {
  const [kind, ...rest] = line.split(" ");
  if (kind === "F") {
    frame = rest[0];
    send("f", frame);
  } else if (kind === "M") {
    leds = rest.map(Number);
  } else if (kind === "L") {
    status = { link: rest[0], phase: Number(rest[1]) };
    send("l", status);
    console.log(`bağlantı: ${rest[0]}, faz ${rest[1]}`);
  } else if (kind === "V") {
    const v = { mask: Number(rest[0]), duty: Number(rest[1]), ms: Number(rest[2]) };
    send("v", v);
    console.log(`titreşim: maske ${v.mask}, güç ${v.duty}, ${v.ms} ms`);
  } else if (kind === "Q") {
    send("q", { src: rest[0], zone: Number(rest[1]), mag: Number(rest[2]) });
    console.log(`deprem olayı gönderildi: ${rest[0]}, bölge ${rest[1]}, güç ${rest[2]}`);
  }
});

const page = readFileSync(join(here, "virtual_board.html"));
createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(page);
  } else if (url.pathname === "/leds") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(leds));
  } else if (url.pathname === "/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    res.write(`event: l\ndata: ${JSON.stringify(status)}\n\n`);
    if (frame) res.write(`event: f\ndata: ${frame}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
  } else if (url.pathname === "/hit" && req.method === "POST") {
    const u = Number(url.searchParams.get("u"));
    const v = Number(url.searchParams.get("v"));
    const mag = Number(url.searchParams.get("mag"));
    if ([u, v, mag].every(Number.isFinite)) board.stdin.write(`hit ${u} ${v} ${mag}\n`);
    res.writeHead(204).end();
  } else {
    res.writeHead(404).end();
  }
}).listen(httpPort, () => {
  console.log(`sanal tahta: http://localhost:${httpPort}  (sunucu aranıyor; yedek adres ${host}:${boardPort})`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    board.kill();
    process.exit(0);
  });
}
