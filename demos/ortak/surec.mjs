// Alt süreçleri Windows, macOS ve Linux'ta aynı biçimde başlatır, durdurur ve tarayıcıyı açar.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import { setTimeout as beklet } from "node:timers/promises";

export const WINDOWS = process.platform === "win32";

export const portAcik = (port) => new Promise((ok) => {
  const soket = createConnection({ port, host: "127.0.0.1" });
  soket.once("connect", () => { soket.destroy(); ok(true); });
  soket.once("error", () => ok(false));
});

function portKomutu(komut, args) {
  const sonuc = spawnSync(komut, args, { encoding: "utf8", timeout: 5000, windowsHide: true });
  if (sonuc.error) throw sonuc.error;
  // lsof eşleşme bulamazsa 1 ile çıkar.
  if (sonuc.status !== 0 && !(komut === "lsof" && sonuc.status === 1 && !sonuc.stderr.trim())) {
    throw new Error(sonuc.stderr.trim() || `${komut} ile portlar denetlenemedi.`);
  }
  return sonuc.stdout.split(/\r?\n/);
}

function portSurecleri(tcp, udp) {
  const pidler = new Set();
  if (WINDOWS) {
    for (const satir of portKomutu("netstat", ["-ano"])) {
      const [protokol, yerel, uzak, ...son] = satir.trim().split(/\s+/);
      const port = Number(yerel?.split(":").at(-1));
      // Dinleyen TCP soketlerinin uzak portu 0'dır. UDP satırlarında uzak port * olur.
      if ((protokol === "TCP" && uzak.endsWith(":0") && tcp.has(port)) || (protokol === "UDP" && udp.has(port))) {
        pidler.add(Number(son.at(-1)));
      }
    }
  } else {
    for (const [protokol, portlar] of [["TCP", tcp], ["UDP", udp]]) {
      if (!portlar.size) continue;
      const args = ["-nP", "-a", `-i${protokol}:${[...portlar].join(",")}`, "-Fpn"];
      if (protokol === "TCP") args.push("-sTCP:LISTEN");
      let pid;
      for (const satir of portKomutu("lsof", args)) {
        if (satir.startsWith("p")) pid = Number(satir.slice(1));
        if (!satir.startsWith("n")) continue;
        const yerelPort = Number(satir.slice(1).split("->")[0].split(":").at(-1));
        if (portlar.has(yerelPort)) pidler.add(pid);
      }
    }
  }
  return pidler;
}

export async function portlariBosalt(tcp, udp = []) {
  const portlar = [...new Set([...tcp, ...udp])];
  for (const port of portlar) {
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Geçersiz demo portu: ${port}`);
  }
  const tcpPortlari = new Set(tcp.filter((port) => port !== 0));
  const udpPortlari = new Set(udp.filter((port) => port !== 0));
  if (!tcpPortlari.size && !udpPortlari.size) return;

  const sahipleriBul = () => portSurecleri(tcpPortlari, udpPortlari);
  const ilkSahipler = sahipleriBul();
  for (const pid of ilkSahipler) {
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) {
      throw new Error(`Demo portlarını kullanan işlem kapatılamadı (PID ${pid}).`);
    }
  }
  if (ilkSahipler.size) console.log(`Demo portlarını boşaltmak için işlemler kapatılıyor (PID ${[...ilkSahipler].join(", ")}).`);

  let sahipler = ilkSahipler;
  for (const sinyal of WINDOWS ? ["SIGTERM"] : ["SIGTERM", "SIGKILL"]) {
    if (!sahipler.size) return;
    for (const pid of sahipler) {
      if (!ilkSahipler.has(pid)) continue;
      try {
        process.kill(pid, sinyal);
      } catch (hata) {
        if (hata.code !== "ESRCH") throw new Error(`Demo portlarını kullanan işlem kapatılamadı (PID ${pid}): ${hata.message}`);
      }
    }
    const son = Date.now() + 1500;
    do {
      await beklet(100);
      sahipler = sahipleriBul();
    } while (sahipler.size && Date.now() < son);
  }
  if (sahipler.size) throw new Error(`Demo portları boşaltılamadı (${portlar.join(", ")}).`);
}

/** Kabuk komutu (örnek: "npm run build"). Durdurulunca onun başlattıkları da durur. */
export function kabukta(komut, secenek = {}) {
  // Unix'te kendi süreç grubu olur; Windows'ta taskkill bütün ağacı kapatır.
  return spawn(komut, { shell: true, detached: !WINDOWS, ...secenek });
}

export function durdur(cocuk) {
  if (!cocuk?.pid || cocuk.exitCode !== null) return;
  try {
    if (WINDOWS) execFileSync("taskkill", ["/pid", String(cocuk.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-cocuk.pid);
  } catch {
    // zaten kapanmış
  }
}

export function tarayiciAc(adres) {
  const [komut, args] = WINDOWS ? ["cmd", ["/c", "start", "", adres]] : process.platform === "darwin" ? ["open", [adres]] : ["xdg-open", [adres]];
  const p = spawn(komut, args, { stdio: "ignore" });
  p.on("error", () => console.log(`Tarayıcıyı elle açın: ${adres}`));
}
