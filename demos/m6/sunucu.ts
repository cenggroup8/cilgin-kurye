// M6 sayfası: asıl canlı gösterim ESP32'nin kendi Wi-Fi'ındaki panel ve fiziksel tahta.
// Bu sayfa girdi/çıktıyı gösterir ve panele yönlendirir.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { demoBaslat } from "../ortak/kit.js";
import { tanim } from "./tanim.js";

const PANEL = "http://192.168.4.1/";
await demoBaslat({
  dizin: dirname(fileURLToPath(import.meta.url)),
  ek: () => ({ panel: PANEL }),
  eylemler: {
    panelVarMi: async () => {
      try {
        const r = await fetch(PANEL, { signal: AbortSignal.timeout(2500) });
        return { ok: r.ok };
      } catch {
        return { ok: false };
      }
    },
  },
  tanim,
});
