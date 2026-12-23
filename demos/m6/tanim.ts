import type { Tanim } from "../ortak/kit.js";

export const tanim: Tanim = {
  id: "m6", port: 7006, kod: "M6", baslik: "LED Tahtası ve ESP32",
  ozet: "Şehrin fiziksel tahtası. Oyunun durumunu ışıkla gösterir, tahtaya vuruşu depreme çevirir.",
  girdiler: [
    { veri: "Tahta durumu", kimden: "motorlar, engeller · sunucudan" },
    { veri: "Ayar ve titreşim komutu", kimden: "sunucudan" },
    { veri: "Hareket sensörü", kimden: "donanım" },
    { veri: "Şehir planı", kimden: "LED haritası için" },
  ],
  ciktilar: [
    { veri: "Işık", kimden: "LED şeritleri" },
    { veri: "Titreşim", kimden: "4 motor" },
    { veri: "Deprem olayı", kimden: "güç ve bölge · sunucuya" },
    { veri: "Sensör verisi ve durum", kimden: "sunucuya" },
  ],
  sahte: "Tahtadaki panel oyun programı değildir: kartın kendi Wi-Fi'ında, firmware'in çizim kodunun sadeleştirilmiş bir kopyasıyla LED'leri gösterir. Motorlar ve sensör henüz bağlı değildir.",
};
