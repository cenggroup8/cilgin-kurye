import type { Tanim } from "../ortak/kit.js";

export const M2_PORT = Number(process.env.M2_PORT ?? 8080);
export const TAHTA_PORT = Number(process.env.BOARD_PORT ?? 47100);
export const ekPortlar = { tcp: [M2_PORT, TAHTA_PORT], udp: [TAHTA_PORT] };

export const tanim: Tanim = {
  id: "m2", port: 7002, kod: "M2", baslik: "Ağ ve Senkronizasyon",
  ozet: "Telefonları, admin panelini ve LED tahtasını oyun sunucusuna bağlar. Gelen her şeyi kontrol eder; oyun kararı vermez.",
  girdiler: [
    { key: "g-telefon", veri: "Telefon mesajları", kimden: "katılım, kontroller, “Beni bul” · M4" },
    { key: "g-admin", veri: "Admin komutları", kimden: "komut ve ayarlar · M5" },
    { key: "g-tahta", veri: "Tahta mesajları", kimden: "deprem, sensör, durum · M6" },
    { key: "g-m1", veri: "Oyun durumu", kimden: "her tikte · M1" },
  ],
  ciktilar: [
    { key: "o-m1", veri: "Kontrol edilmiş girişler", kimden: "M1'e" },
    { key: "o-telefon", veri: "Saniyede 30 oyun durumu", kimden: "telefonlara" },
    { key: "o-admin", veri: "Durum, ölçümler, cevaplar", kimden: "admin paneline" },
    { key: "o-tahta-udp", veri: "Tahta durumu ve komutlar", kimden: "LED tahtasına" },
  ],
  sahte: "Ağ, sunucu ve mesajlar gerçek M2 kodudur. Oyunun yerinde sahte bir M1 vardır (motorlar telefondan yönetilmez). Telefondaki ekran oyun değil, M2'yi denemek için sade bir kumandadır. Ağ kötüleştirme şu an yalnız tahta bağlantısındadır.",
};
