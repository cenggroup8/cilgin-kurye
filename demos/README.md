# Modül demoları

4 Aralık modül demosu için her modülün ayrı demosu. Her demo tek başına çalışır ve modülün
depodaki gerçek kodunu kullanır; modül klasörlerindeki hiçbir dosya değiştirilmez.

## Açmak

Gereken: **Node.js 24** (LTS). Başka bir şey kurmaya gerek yok.

| İşletim sistemi | Ne yapılır |
|---|---|
| Windows | `Demo.bat` dosyasına çift tıkla |
| macOS | `Demo.command` dosyasına çift tıkla |
| Terminal (hepsi) | `node demo.mjs` (ya da doğrudan `node demo.mjs m2`) |

Açılan pencerede modül numarasını (1–6) yaz. Tarayıcı kendiliğinden açılır. İlk açılışta eksik
paketler kurulur (internet gerekir). Kapatmak için pencerede Ctrl+C. İkinci bir demo için
dosyayı yeniden aç.

## Demolar

| No | Sayfa | Ekranda ne var |
|---|---|---|
| 1 (M1) | http://localhost:7001 | Lobi, maç akışı, teslimat ve ceza, haritadan engel koyma, ayarlar ve etki grafikleri |
| 2 (M2) | http://localhost:7002 + telefonlar | Gerçek ağda telefon bağlama, hatalı mesajlar, admin komutları, LED tahtası, canlı ağ grafikleri |
| 3 (M3) | http://localhost:7003 | Sürüş ve fizik; canlı şehirde trafik, bot ve rota |
| 4 (M4) | http://localhost:7004 + telefon | Gerçek telefon oyunu ve kötü ağ denemesi |
| 5 (M5) | http://localhost:5175/demo | M5-2 demo sayfası: gerçek admin paneli, senaryolar, grafikler |
| 6 (M6) | http://localhost:7006 + http://192.168.4.1 | ESP32 paneli (`M6-led-board/panel`) ve fiziksel tahta |

M1, M2, M3, M4 ve M6 sayfalarında iki sekme var: **Tanıtım** (girdi → modül → çıktı) ve **Demo**
(kategoriler; sıra yok, her girdi serbestçe verilir). Sunum kumandasındaki PageDown / PageUp
kategori değiştirir.

## 5 senaryo (M1 ve M2)

M1 ve M2 demolarında **Demo** sekmesinin sol listesinin sonunda **5 senaryo** sekmesi vardır.
Senaryo üstteki düğmelerden seçilir (kumandada PageDown / PageUp da gezer). Her senaryo iki kez çalışır (koşu A ve B), yalnız girdi farklıdır; değişen çıktılar sarı
görünür ve altta iki koşunun terminal dökümü durur. Girdiler sayfada değiştirilebilir. Kurallar
modülün gerçek kodudur, çevresi sahte veridir.

Senaryolar `m1/senaryolar.ts` ve `m2/senaryolar.ts` içinde; ortak motor ve sekme `ortak/senaryo.ts` ve
`ortak/senaryolar.js`.

## Sunumdan önce

1. Her demoyu internet varken bir kez aç.
2. M2 ve M4: telefon ve bilgisayar aynı Wi-Fi'da olmalı. Okul ağı cihazları birbirinden ayırıyorsa
   telefonun hotspot'unu kullan.
3. Windows güvenlik duvarı ya da macOS "gelen bağlantılar" diye sorarsa izin ver, yoksa telefon
   bağlanamaz.
4. M2 8080 ve 47100 portlarını kullanır; başka bir oyun sunucusu açık olmasın.
5. M6: bilgisayarı `CilginKurye-Tahta` ağına bağla (şifre `kurye1234`).

## Bilinen sınırlar (sorulursa doğrusunu söyle)

- **M1:** oyun döngüsü bu demoya bağlı değil; gerçek parçaları (maç, teslimat, ceza, engeller,
  deprem) her tikte demo çağırır. Kendiliğinden çıkan engeller ve “oyuncunun önüne engel koy”
  gerçek M1 koduyla çalışır; motorların yeri ve yönü sahte hareketten gelir. Deprem gerçek M1
  koduyla çalışır; tahta bağlı sayılmaz (titreşim yok), el vurma olayını sayfadaki düğme taklit
  eder. Ayar grafikleri gerçek M1 sınıflarının ayrı bir kopyasıyla çizilir.
- **M2:** oyunun yerinde `M2-network/test/fakes/fakeM1.ts` var; ağ kötüleştirme yalnız tahta
  bağlantısında.
- **M3:** canlı şehirde M1 yerine yalnız paket verme ve teslim kuralı var; bot rotası yalnız
  engeller değişince yeniden hesaplanır (yol hızları her tikte verilince botlar teslimat
  yapamıyordu).
- **M4, M5:** oyun sunucusu yerine modülün kendi sahte sunucusu.
- **M6:** ESP32 paneli firmware'in kopya çizim kodunu kullanır; motor ve sensör bağlı değil.

## Klasörler

```
demos/
  demo.mjs, Demo.bat, Demo.command   başlatıcı
  ortak/                             sayfa iskeleti, grafik, harita, küçük sunucu
  m1/ m2/ m3/ m4/ m6/                her demonun sunucusu ve sayfası
```

M5'in klasörü yok: sayfası `M5-admin-panel/test/fake-server/` içinde.
