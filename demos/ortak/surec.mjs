// Alt süreçleri Windows, macOS ve Linux'ta aynı biçimde başlatır, durdurur ve tarayıcıyı açar.
import { execFileSync, spawn } from "node:child_process";

export const WINDOWS = process.platform === "win32";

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
