import { $, el, eylem, bilgiAl, sunumKur, sunum, dugme, grup } from "./ortak.js";
const bilgi = await bilgiAl();
const { ek } = bilgi;
const yukle = () => ($("oyun").src = ek.yerel);
$("qr").innerHTML = ek.qr;
$("adres").textContent = ek.telefon || "Ağ adresi yok: Wi-Fi'a bağlanıp demoyu yeniden başlatın.";
$("kod").textContent = ek.kod;
$("ayri").href = ek.yerel;
$("yenile").onclick = yukle;
setTimeout(yukle, 2500);
async function ag(delayMs, kayipYuzde) {
  await eylem("ag", { delayMs, loss: kayipYuzde / 100 });
  setTimeout(yukle, 2500);
  sunum.cikti(`Sahte sunucu ${delayMs} ms gecikme, %${kayipYuzde} kayıpla yeniden başladı. Oyuna yeniden katılmak gerekebilir.`, "iyi");
}
const alan = (yazi, id, deger) => el("label", {}, yazi, el("input", { id, type: "number", value: String(deger) }));
$("ag").append(
  grup("Ağ koşulu (hazır)", dugme("Temiz ağ", "", () => ag(0, 0)), dugme("150 ms gecikme", "", () => ag(150, 0)), dugme("150 ms + %20 kayıp", "", () => ag(150, 20)), dugme("400 ms gecikme", "çok kötü ağ", () => ag(400, 0))),
  grup("Ağ koşulu (istediğiniz değer)", alan("Gecikme (ms, en çok 2000)", "nd", 250), alan("Kayıp (%, en çok 90)", "nk", 10), dugme("Uygula", "", () => ag(+$("nd").value, +$("nk").value), "ana")));
sunumKur(bilgi, [
  { ad: "Telefondan oyna", aciklama: "Telefon aynı Wi-Fi'da olmalı. Katılma, takım seçme, sürüş, “Beni bul”, yenileyince geri dönme: hepsi serbestçe denenir.", goster: ["qr", "oyun"] },
  { ad: "Bilgisayarda oyna", aciklama: "Aynı oyun ekranı, telefon boyutunda.", goster: ["oyun"] },
  { ad: "Kötü ağ", aciklama: "Gecikme ve kaybı seçin, sonra oyunu tekrar sürün.", goster: ["ag", "oyun"] },
], { sonIslem: true });
