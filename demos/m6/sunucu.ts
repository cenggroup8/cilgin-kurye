// M6 sayfası: asıl canlı gösterim ESP32'nin kendi Wi-Fi'ındaki panel ve fiziksel tahta.
// Bu sayfa girdi/çıktıyı gösterir ve panele yönlendirir.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { demoBaslat } from "../ortak/kit.js";
import { githubKaynak } from "../ortak/kaynak.ts";
import { tanim } from "./tanim.js";

const PANEL = "http://192.168.4.1/";
// M6-led-board/panel/src/panel_page.h içindeki sayfa başlığı. Aynı adreste modem de olabilir.
const PANEL_BASLIGI = "<title>Çılgın Kurye Tahta</title>";
await demoBaslat({
  dizin: dirname(fileURLToPath(import.meta.url)),
  ek: () => ({
    panel: PANEL,
    kontrolKaynagi: githubKaynak("demos/m6/sunucu.ts", "panelVarMi: async ("),
    panelKaynagi: githubKaynak("M6-led-board/panel/src/main.cpp", "server.on(\"/\","),
  }),
  eylemler: {
    panelVarMi: async () => {
      try {
        const r = await fetch(PANEL, { signal: AbortSignal.timeout(2500) });
        const tahta = r.ok && (await r.text()).includes(PANEL_BASLIGI);
        return { ok: tahta, baskaCihaz: !tahta };
      } catch {
        return { ok: false };
      }
    },
  },
  tanim,
});
