// Demo başlatıcısı (Windows, macOS, Linux). Çift tıklamak için: Demo.bat ya da Demo.command.
//   node demo.mjs        menü sorar
//   node demo.mjs m2     doğrudan M2
//   node demo.mjs all    altı modül tek sitede
// DEMO_OPEN=0 verilirse tarayıcı açılmaz.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { portAcik, portlariBosalt, tarayiciAc, WINDOWS } from "./ortak/surec.mjs";
import { siteBaslat } from "./site.mjs";

const BURASI = dirname(fileURLToPath(import.meta.url));
const DEPO = dirname(BURASI);
const AC = process.env.DEMO_OPEN !== "0";
const M5_PORT = 5175;

const DEMOLAR = {
  m1: { ad: "M1  Oyun sunucusu ve kurallar", paket: [] },
  m2: { ad: "M2  Ağ ve senkronizasyon", paket: ["M2-network"] },
  m3: { ad: "M3  Fizik, trafik ve yapay zekâ", paket: ["M3-physics-traffic"] },
  m4: { ad: "M4  Telefon oyunu ve 3D şehir", paket: ["M4-player-client"] },
  m5: { ad: "M5  Admin paneli", paket: ["M5-admin-panel"] },
  m6: { ad: "M6  LED tahtası ve ESP32", paket: [] },
};

function bitir(mesaj) {
  console.error(`\n${mesaj}\n`);
  process.exit(1);
}

const [surum] = process.versions.node.split(".").map(Number);
if (surum < 24) bitir(`Node.js 24 ya da yenisi gerekiyor (bu bilgisayarda ${process.versions.node}). https://nodejs.org adresinden LTS sürümünü kurun.`);

async function sec() {
  console.log("\nÇılgın Kurye modül demoları\n");
  console.log("  0   Tüm demolar");
  Object.values(DEMOLAR).forEach((d) => console.log(`  ${d.ad}`));
  const soru = createInterface({ input: process.stdin, output: process.stdout });
  const cevap = (await soru.question("\nHangi modül? (0-6): ")).trim().toLowerCase();
  soru.close();
  if (cevap === "0" || cevap === "all") return "all";
  return cevap.startsWith("m") ? cevap : `m${cevap}`;
}

/** Eksik demo paketlerini ilgili modülün klasöründe kurar. */
function paketler(klasor) {
  const yol = join(DEPO, klasor);
  const { dependencies, devDependencies } = JSON.parse(readFileSync(join(yol, "package.json"), "utf8"));
  const paketAdlari = Object.keys({ ...dependencies, ...devDependencies });
  if (paketAdlari.every((ad) => existsSync(join(yol, "node_modules", ad, "package.json")))) return;
  console.log(`\n${klasor} için eksik paketler kuruluyor...`);
  const komut = existsSync(join(yol, "package-lock.json")) ? "npm ci" : "npm install";
  const r = spawnSync(`${komut} --include=dev --no-audit --no-fund`, { cwd: yol, shell: true, stdio: "inherit" });
  if (r.status !== 0) bitir(`${klasor} paketleri kurulamadı. İnternet bağlantısını kontrol edip yeniden deneyin.`);
}

const m5Klasoru = join(DEPO, "M5-admin-panel");

function m5Derle() {
  if (spawnSync("npm run build", { cwd: m5Klasoru, shell: true, stdio: "inherit" }).status !== 0) {
    bitir("M5 paneli derlenemedi.");
  }
}

function demoSureci(secim, env, m5Port = M5_PORT, detached = false) {
  const tsx = join(BURASI, "node_modules", "tsx", "dist", "cli.mjs");
  const klasor = DEMOLAR[secim].paket[0];
  const cwd = (secim === "m3" || secim === "m4" || secim === "m5") ? join(DEPO, klasor) : BURASI;
  const args = {
    m3: ["node_modules/vite/bin/vite.js", "--config", "demo/web/vite.config.ts"],
    m4: ["tools/demo/sunucu.ts"],
    m5: ["test/fake-server/server.ts", "--port", String(m5Port)],
  }[secim] ?? [tsx, join(BURASI, secim, "sunucu.ts")];
  return spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, detached, stdio: "inherit" });
}

async function demoPortlariniBosalt(secim) {
  if (secim === "m5") return portlariBosalt([M5_PORT]);
  const tanimYolu = secim === "m3" ? "../M3-physics-traffic/demo/web/tanim.ts"
    : secim === "m4" ? "../M4-player-client/tools/demo/tanim.ts" : `./${secim}/tanim.ts`;
  const { tanim, ekPortlar } = await import(tanimYolu);
  const port = Number(process.env.DEMO_PORT ?? tanim.port);
  await portlariBosalt([port, ...(ekPortlar?.tcp ?? [])], ekPortlar?.udp);
}

/** Çalışan demoyu bekler. Ctrl+C aynı pencereden demoya da ulaşır; kapanışı o yapar. */
function bekle(cocuk) {
  process.on("SIGINT", () => {});
  process.on("SIGHUP", () => {});
  process.on("SIGTERM", () => cocuk.kill("SIGTERM"));
  cocuk.on("close", (kod) => process.exit(kod ?? 0));
}

const cevap = (process.argv[2] ?? (await sec())).toLowerCase();
const secim = cevap === "0" ? "all" : cevap;

if (secim === "all") {
  paketler("demos");
  for (const { paket } of Object.values(DEMOLAR)) {
    for (const klasor of paket) paketler(klasor);
  }
  m5Derle();
  await siteBaslat(DEMOLAR, (id, env, port) => demoSureci(id, env, port, !WINDOWS), AC)
    .catch((hata) => bitir(hata.message));
} else {
  if (!Object.hasOwn(DEMOLAR, secim)) bitir(`"${secim}" diye bir demo yok. all veya m1 ... m6 yazın.`);
  const demo = DEMOLAR[secim];
  if (secim !== "m3" && secim !== "m4") paketler("demos");
  for (const k of demo.paket) paketler(k);
  if (secim === "m5") m5Derle();

  if (secim === "m3" && process.argv[3] === "--step") {
    const sonuc = spawnSync("npm run demo -- --step", { cwd: join(DEPO, demo.paket[0]), shell: true, stdio: "inherit" });
    if (sonuc.error) bitir(sonuc.error.message);
    process.exit(sonuc.status ?? 1);
  }

  await demoPortlariniBosalt(secim).catch((hata) => bitir(hata.message));
  bekle(demoSureci(secim, { DEMO_OPEN: AC ? "1" : "0" }));
  if (secim === "m5") {
    for (let i = 0; i < 60; i++) {
      if (await portAcik(M5_PORT)) {
        const adres = `http://localhost:${M5_PORT}/demo`;
        console.log(`\nSunum sayfası: ${adres}\nKapatmak için Ctrl+C\n`);
        if (AC) tarayiciAc(adres);
        break;
      }
      await new Promise((ok) => setTimeout(ok, 500));
    }
  }
}
