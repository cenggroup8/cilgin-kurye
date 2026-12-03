import { $, bilgiAl, sunumKur } from "./ortak.js";
import { senaryoSunumu } from "/scenario-assets/senaryolar.js";
const bilgi = await bilgiAl();
const { ek } = bilgi;
const yukle = () => ($("oyun").src = ek.yerel);
$("qr").innerHTML = ek.qr;
$("adres").textContent = ek.telefon || "Ağ adresi yok: Wi-Fi'a bağlanıp demoyu yeniden başlatın.";
$("kod").textContent = ek.kod;
$("ayri").href = ek.yerel;
$("yenile").onclick = yukle;
sunumKur(bilgi, [
  { ad: "Telefondan oyna", aciklama: "Telefon aynı Wi-Fi'da olmalı. Katılma, takım seçme, sürüş, “Beni bul”, yenileyince geri dönme: hepsi serbestçe denenir.", goster: ["qr", "oyun"] },
  { ad: "Bilgisayarda oyna", aciklama: "Aynı oyun ekranı, telefon boyutunda.", goster: ["oyun"] },
], {
  senaryolar: senaryoSunumu(),
  secildi() {
    if (!$("oyun").hasAttribute("src")) yukle();
  },
});
