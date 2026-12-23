import type { Tanim } from "../ortak/kit.js";

export const tanim: Tanim = {
  id: "m1", port: 7001, kod: "M1", baslik: "Oyun Sunucusu ve Kurallar",
  ozet: "Oyunun beyni. Oyunun tek gerçek durumunu tutar: takımlar, teslimatlar, puanlar, cezalar ve engeller. Ne olacağına yalnız M1 karar verir.",
  girdiler: [
    { key: "g-join", veri: "Katılım ve bağlantı", kimden: "oyuncular · M2'den" },
    { key: "g-admin", veri: "Admin komutları", kimden: "başlat, ayar, engel · M2'den" },
    { key: "g-fizik", veri: "Motor konumu ve düşme", kimden: "M3'ten" },
    { key: "g-trafik", veri: "Yolculuk süreleri", kimden: "M3'ten" },
    { key: "g-tahta", veri: "Tahtadan deprem olayı", kimden: "güç ve bölge · M6'dan, M2 üzerinden" },
  ],
  ciktilar: [
    { key: "o-durum", veri: "Oyun durumu", kimden: "aşama, süre, puan, hedef" },
    { key: "o-olay", veri: "Oyun olayları", kimden: "teslimat, deprem, bot, kazanan" },
    { key: "o-cevap", veri: "Komut cevabı", kimden: "admin'e ok ya da hata" },
    { key: "o-param", veri: "Ayar değerleri", kimden: "ilgili modüllere" },
  ],
  sahte: "Kurallar gerçek M1 kodudur. M2 ve M6 yerine bu sayfadaki düğmeler, M3 yerine motorları yollarda yürüten basit bir taklit vardır. Oyun döngüsü bu demoya bağlı değildir; M1 parçalarını demo sırayla çağırır. Tahta bağlı sayılmaz, bu yüzden titreşim olmaz.",
};
