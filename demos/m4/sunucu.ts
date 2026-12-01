// M4 demosu: gerçek telefon oyunu (M4-player-client/src), M4'ün kendi geliştirme komutuyla.
// Oyun sunucusu yerine M4-2'nin kayıt oynatan sahte sunucusu var (--replay).
import type { ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { phoneAddresses, phoneUrl } from "../../M4-player-client/tools/phone-address.js";
import { demoBaslat, modulSureci, REPO } from "../ortak/kit.js";
import { tanim } from "./tanim.js";
import { durdur } from "../ortak/surec.mjs";

const PORT = 7014;
const KOD = "123456";
const QR = createRequire(join(REPO, "M4-player-client/package.json"))("qrcode") as { toString(s: string, o: object): Promise<string> };
const lan = phoneAddresses(networkInterfaces())[0]?.address;
const telefon = lan ? phoneUrl(lan, PORT, KOD) : "";
const qr = telefon ? await QR.toString(telefon, { type: "svg", margin: 1 }) : "";
let surec: ChildProcess | undefined;
let ag = { delayMs: 0, loss: 0 };

const demo = await demoBaslat({
  dizin: dirname(fileURLToPath(import.meta.url)),
  ek: () => ({ yerel: `http://localhost:${PORT}/?code=${KOD}`, telefon, qr, kod: KOD, ag }),
  eylemler: {
    ag: async (a) => {
      ag = { delayMs: Math.min(2000, Math.max(0, Number(a.delayMs) || 0)), loss: Math.min(0.9, Math.max(0, Number(a.loss) || 0)) };
      await ac();
      return { ok: true };
    },
  },
  tanim,
});

async function ac(): Promise<void> {
  const eski = surec;
  if (eski?.pid && eski.exitCode === null) {
    await new Promise<void>((ok) => {
      eski.once("close", () => ok());
      durdur(eski);
    });
  }
  surec = modulSureci(demo, "M4-player-client", `node --import tsx tools/dev.ts --replay --port ${PORT} --delay-ms ${ag.delayMs} --loss ${ag.loss}`);
}
await ac();
