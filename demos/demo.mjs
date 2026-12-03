// Demo başlatıcısı (Windows, macOS, Linux). Çift tıklamak için: Demo.bat ya da Demo.command.
//   node demo.mjs        menü sorar
//   node demo.mjs m2     doğrudan M2
// DEMO_OPEN=0 verilirse tarayıcı açılmaz.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { portlariBosalt, tarayiciAc } from "./ortak/surec.mjs";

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
  Object.values(DEMOLAR).forEach((d) => console.log(`  ${d.ad}`));
  const soru = createInterface({ input: process.stdin, output: process.stdout });
  const cevap = (await soru.question("\nHangi modül? (1-6): ")).trim().toLowerCase();
  soru.close();
  return cevap.startsWith("m") ? cevap : `m${cevap}`;
}

/** Paketleri yoksa kurar (ilk açılışta internet gerekir). */
function paketler(klasor) {
  const yol = join(DEPO, klasor);
  if (existsSync(join(yol, "node_modules"))) return;
  console.log(`\n${klasor} paketleri kuruluyor (yalnız ilk açılışta)...`);
  const komut = existsSync(join(yol, "package-lock.json")) ? "npm ci" : "npm install";
  const r = spawnSync(`${komut} --no-audit --no-fund`, { cwd: yol, shell: true, stdio: "inherit" });
  if (r.status !== 0) bitir(`${klasor} paketleri kurulamadı. İnternet bağlantısını kontrol edip yeniden deneyin.`);
}

const portAcik = (port) => new Promise((ok) => {
  const s = createConnection({ port, host: "127.0.0.1" });
  s.once("connect", () => { s.destroy(); ok(true); });
  s.once("error", () => ok(false));
});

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

const secim = (process.argv[2] ?? (await sec())).toLowerCase();
if (!Object.hasOwn(DEMOLAR, secim)) bitir(`"${secim}" diye bir demo yok. m1 ... m6 yazın.`);
const demo = DEMOLAR[secim];

if (secim === "m3") {
  const [klasor] = demo.paket;
  paketler(klasor);
  const terminal = process.argv[3] === "--step";
  if (!terminal) await demoPortlariniBosalt(secim).catch((hata) => bitir(hata.message));
  const komut = terminal ? "npm run demo -- --step" : "npm run demo:web";
  const sonuc = spawnSync(komut, { cwd: join(DEPO, klasor), shell: true, stdio: "inherit" });
  if (sonuc.error) bitir(sonuc.error.message);
  process.exit(sonuc.status ?? 1);
}

if (secim !== "m4") paketler("demos");
for (const k of demo.paket) paketler(k);

const m5Klasoru = join(DEPO, "M5-admin-panel");
if (secim === "m5" && spawnSync("npm run build", { cwd: m5Klasoru, shell: true, stdio: "inherit" }).status !== 0) {
  bitir("M5 paneli derlenemedi.");
}
await demoPortlariniBosalt(secim).catch((hata) => bitir(hata.message));

if (secim === "m4") {
  bekle(spawn(process.execPath, ["tools/demo/sunucu.ts"], {
    cwd: join(DEPO, demo.paket[0]), stdio: "inherit", env: { ...process.env, DEMO_OPEN: AC ? "1" : "0" },
  }));
} else if (secim === "m5") {
  // M5-2'nin kendi demo sayfası: kendi komutuyla derlenir ve sunulur.
  const sunucu = spawn(process.execPath, ["test/fake-server/server.ts", "--port", String(M5_PORT)], { cwd: m5Klasoru, stdio: "inherit" });
  bekle(sunucu);
  for (let i = 0; i < 60; i++) {
    if (await portAcik(M5_PORT)) {
      const adres = `http://localhost:${M5_PORT}/demo`;
      console.log(`\nSunum sayfası: ${adres}\nKapatmak için Ctrl+C\n`);
      if (AC) tarayiciAc(adres);
      break;
    }
    await new Promise((ok) => setTimeout(ok, 500));
  }
} else {
  const tsx = join(BURASI, "node_modules", "tsx", "dist", "cli.mjs");
  bekle(spawn(process.execPath, [tsx, join(BURASI, secim, "sunucu.ts")], { cwd: BURASI, stdio: "inherit", env: { ...process.env, DEMO_OPEN: AC ? "1" : "0" } }));
}
