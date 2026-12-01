import { $, eylem, bilgiAl, sunumKur, sunum, dugme, grup } from "./ortak.js";
const bilgi = await bilgiAl();
$("panel").href = bilgi.ek.panel;
$("baglan").append(grup("Tahta",
  dugme("Tahtaya ulaşılıyor mu?", "", async () => {
    const { ok } = await eylem("panelVarMi");
    sunum.cikti(ok ? "Tahta paneli cevap veriyor" : "Ulaşılamadı: bilgisayar CilginKurye-Tahta ağında mı?", ok ? "iyi" : "hata");
  }),
  dugme("Tahta panelini aç", "192.168.4.1", () => { window.open(bilgi.ek.panel, "esp32"); sunum.cikti("Panel yeni sekmede açıldı"); }, "ana")));
sunumKur(bilgi, [
  { ad: "Fiziksel tahta", aciklama: "Tahtaya güç verin, Wi-Fi ağına bağlanın, panelden istediğinizi deneyin. İnternet gider, bu sayfa açık kalır.", goster: ["wifi", "baglan", "ozellik"] },
], { sonIslem: true });
