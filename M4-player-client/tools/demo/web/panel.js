import { $, bilgiAl, sunumKur } from "./ortak.js";
import { senaryoSunumu } from "/scenario-assets/senaryolar.js";
const bilgi = await bilgiAl();
const { ek } = bilgi;
const oyun = $("oyun");
const yukle = () => (oyun.src = ek.yerel);
const kapat = () => oyun.removeAttribute("src");
$("qr").innerHTML = ek.qr;
$("adres").textContent = ek.telefon || "Ağ adresi yok: Wi-Fi'a bağlanıp demoyu yeniden başlatın.";
$("kod").textContent = ek.kod;
$("ayri").href = ek.yerel;
$("ayri").onclick = kapat;
$("yenile").onclick = yukle;
sunumKur(bilgi, [
  { ad: "Telefondan oyna", aciklama: "Telefonu aynı Wi-Fi ağına bağlayın ve QR kodunu tarayın. Demo tek oyunculudur.", goster: ["qr"] },
  { ad: "Bilgisayarda oyna", aciklama: "Aynı oyun ekranı, telefon boyutunda.", goster: ["oyun"] },
], {
  senaryolar: senaryoSunumu(),
  secildi(gorunumler) {
    if (gorunumler.includes("oyun")) {
      if (!oyun.hasAttribute("src")) yukle();
    } else {
      kapat();
    }
  },
});
