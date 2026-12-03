import type { Tanim } from "../ortak/kit.js";

export const SURUS_PORT = 7013;
export const ekPortlar = { tcp: [SURUS_PORT] };

export const tanim: Tanim = {
  id: "m3", port: 7003, kod: "M3", baslik: "Fizik, Trafik ve Yapay Zekâ",
  ozet: "Motorların nasıl hareket ettiğini, çarpışma ve düşmeyi, şehirdeki araçları ve botları hesaplar.",
  girdiler: [
    { veri: "Sürüş tuşları", kimden: "gaz, fren, yön · M1'den" },
    { veri: "Oyun verisi", kimden: "engeller, deprem, düşenler · M1'den" },
    { veri: "Fizik ayarları", kimden: "hız, yol tutuşu, araç sayısı · admin" },
    { veri: "Şehir planı", kimden: "ortak dosya" },
  ],
  ciktilar: [
    { veri: "Motor konumları", kimden: "hız, yatış, kayma" },
    { veri: "Çarpışma ve düşme", kimden: "M1'e" },
    { veri: "Araçlar ve botlar", kimden: "NPC konumu, bot tuşları" },
    { veri: "Yolculuk süreleri", kimden: "teslimat puanı için M1'e" },
  ],
  sahte: "Fizik, çarpışma, trafik, bot ve rota gerçek M3 kodudur. Sürüş ekranı M3'ün kendi deneme sayfasıdır. Canlı şehirde M1 yerine yalnız paket verme ve teslim kuralı vardır (M3'ün testindeki kuralın aynısı); düşen bot 3 saniye sonra kaldırılır ve rota yalnız engeller değişince yeniden hesaplanır. Oyunun 3D ekranı M4'tedir.",
};
