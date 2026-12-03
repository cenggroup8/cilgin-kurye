import { fork, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { json as readJson } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { demoCode } from "../../test/fake-server/fakeServer.ts";
import { phoneAddresses, phoneUrl } from "../phone-address.ts";
import { runScenario, scenarios } from "./scenarios.ts";
import { OYUN_PORT, tanim } from "./tanim.ts";

const port = Number(process.env.DEMO_PORT ?? tanim.port);
if (![port, OYUN_PORT].every((value) => Number.isInteger(value) && value >= 1 && value <= 65535) || port === OYUN_PORT) {
  throw new RangeError("Demo ve oyun için 1–65535 arasında iki farklı port seçin.");
}
const lan = phoneAddresses(networkInterfaces())[0]?.address;
const telefon = lan ? phoneUrl(lan, OYUN_PORT, demoCode) : "";
const qr = telefon ? await QRCode.toString(telefon, { type: "svg", margin: 1 }) : "";
const bilgi = {
  tanim,
  ek: { yerel: phoneUrl("localhost", OYUN_PORT, demoCode), telefon, qr, kod: demoCode },
  scenarios: scenarios.map(({ name, code, title, functions }) => ({ name, code, title, functions })),
};
const files = new Map<string, [string, string]>([
  ["/", ["sayfa.html", "text/html"]],
  ["/panel.js", ["panel.js", "text/javascript"]],
  ["/ortak.js", ["ortak.js", "text/javascript"]],
  ["/scenarios.js", ["scenarios.js", "text/javascript"]],
  ["/ortak.css", ["ortak.css", "text/css"]],
  ["/scenarios.css", ["scenarios.css", "text/css"]],
]);

let game: ChildProcess | undefined;
let closing = false;
let networkChange = Promise.resolve();

async function restartGame(delayMs: number, loss: number) {
  if (game && game.exitCode === null && game.signalCode === null) {
    const stopped = once(game, "exit");
    game.kill();
    await stopped;
  }
  if (closing) return;
  const child = fork(fileURLToPath(new URL("../dev.ts", import.meta.url)), [
    "--replay", "--port", String(OYUN_PORT), "--delay-ms", String(delayMs), "--loss", String(loss),
  ], { stdio: ["ignore", "inherit", "inherit", "ipc"], execArgv: [] });
  game = child;
  const waiting = new AbortController();
  try {
    await Promise.race([
      once(child, "message", { signal: waiting.signal }),
      once(child, "exit", { signal: waiting.signal }).then(() => {
        throw new Error(`Oyun sunucusu başlatılamadı (port ${OYUN_PORT}).`);
      }),
    ]);
  } finally {
    waiting.abort();
  }
}

function applyNetwork(delayMs: number, loss: number) {
  const change = networkChange.then(() => restartGame(delayMs, loss));
  networkChange = change.catch(() => {});
  return change;
}

const server = createServer(async (req, res) => {
  const [path] = (req.url ?? "/").split("?");
  const host = req.headers.host;
  const json = (value: unknown, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(value));
  };
  if ((host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) ||
      (req.headers.origin && req.headers.origin !== `http://${host}`)) return json({ ok: false }, 403);

  try {
    if (path === "/action/ag" && req.method === "POST") {
      const args = await readJson(req).catch(() => null);
      if (!args || typeof args !== "object" || !("delayMs" in args) || !("loss" in args)) {
        return json({ ok: false }, 400);
      }
      const { delayMs, loss } = args;
      const delay = Math.min(2000, Math.max(0, Number(delayMs) || 0));
      const packetLoss = Math.min(0.9, Math.max(0, Number(loss) || 0));
      await applyNetwork(delay, packetLoss);
      return json({ ok: true, delayMs: delay, loss: packetLoss });
    }
    if (req.method !== "GET") return json({ ok: false }, 405);
    if (path === "/info") {
      await networkChange;
      return json(bilgi);
    }
    const scenario = scenarios.find(({ name }) => path === `/scenarios/${name}`);
    if (scenario) return json(await runScenario(scenario, "Web"));

    const file = files.get(path);
    if (!file) return json({ ok: false }, 404);
    const [name, type] = file;
    const body = await readFile(new URL(`web/${name}`, import.meta.url));
    res.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" }).end(body);
  } catch {
    json({ ok: false }, 500);
  }
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => {
    closing = true;
    game?.kill();
    server.close();
  });
}

try {
  const listening = once(server, "listening");
  server.listen(port, "127.0.0.1");
  await listening;
  await applyNetwork(0, 0);
  if (!closing) {
    const address = `http://127.0.0.1:${port}`;
    console.log(`\n${tanim.baslik}\nSunum sayfası: ${address}\nKapatmak için Ctrl+C\n`);
    if (process.env.DEMO_OPEN !== "0") {
      const [command, args] = process.platform === "win32" ? ["cmd.exe", ["/c", "start", "", address]]
        : process.platform === "darwin" ? ["open", [address]] : ["xdg-open", [address]];
      spawn(command, args, { stdio: "ignore" }).on("error", () => console.log(`Tarayıcıda açın: ${address}`)).unref();
    }
  }
} catch (error) {
  game?.kill();
  server.close();
  if (!closing) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
