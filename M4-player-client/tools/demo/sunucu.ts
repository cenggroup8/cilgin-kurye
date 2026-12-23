import { fork, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { senaryoHttp } from "../../../demos/ortak/senaryo-http.ts";
import { m4Senaryolari } from "./comparisons.ts";
import { demoCode } from "../../test/fake-server/fakeServer.ts";
import { phoneAddresses, phoneUrl } from "../phone-address.ts";
import { runScenario, scenarios } from "./scenarios.ts";
import { OYUN_PORT, tanim } from "./tanim.ts";

const karsilastirma = senaryoHttp(m4Senaryolari);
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
  ["/ortak.css", ["ortak.css", "text/css"]],
]);

let game: ChildProcess | undefined;
let closing = false;

async function startGame() {
  const child = fork(fileURLToPath(new URL("../dev.ts", import.meta.url)), [
    "--replay", "--presentation", "--port", String(OYUN_PORT),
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
    if (await karsilastirma(req, res, path)) return;
    if (req.method !== "GET") return json({ ok: false }, 405);
    if (path === "/info") return json(bilgi);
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
  await startGame();
  if (!closing) {
    const listening = once(server, "listening");
    server.listen(port, "127.0.0.1");
    await listening;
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
