export const OYUN_PORT = Number(process.env.DEMO_GAME_PORT ?? 7014);
export const ekPortlar = { tcp: [OYUN_PORT] };

export const tanim = {
  id: "m4", port: 7004, kod: "M4", baslik: "Oyuncu İstemcisi ve 3D Şehir",
  ozet: "Oyuncunun telefonda gördüğü oyun: katılım, takım seçimi, 3D şehir ve sürüş tuşları. Yalnız tuşları gönderir; kararı sunucu verir.",
  girdiler: [
    { veri: "Dokunma", kimden: "oyuncunun tuşları" },
    { veri: "Oyun durumu", kimden: "saniyede 30 · sunucudan" },
    { veri: "Katılım cevabı ve ping", kimden: "sunucudan" },
    { veri: "3D modeller, şehir planı", kimden: "sayfa açılırken" },
  ],
  ciktilar: [
    { veri: "Sürüş kontrolleri", kimden: "gaz, fren, yön · sunucuya" },
    { veri: "Katılım ve “Beni bul”", kimden: "sunucuya" },
    { veri: "Ping cevabı", kimden: "sunucuya" },
    { veri: "Ekran", kimden: "3D şehir, pusula, puan" },
  ],
  sahte: "Telefondaki oyun gerçek M4 kodudur. Sahte sunucu tek oyunculu bir maç oynatır. Sunucu ve telefon, gaz, fren ve yöne tepki veren basit bir sürüş kullanır. Binalar, araçlar ve engeller sahnede görünür ve motor içlerinden geçebilir.",
};
