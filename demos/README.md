# Modül demoları

4 Aralık modül demosu için her modülün ayrı demosu. Demolar ilgili modülün depodaki gerçek kodunu kullanır.

## Açmak

Gereken: **Node.js 24** (LTS). Linux'ta portları boşaltmak için `lsof` gerekir.

| İşletim sistemi | Ne yapılır |
|---|---|
| Windows | `Demo.bat` dosyasına çift tıkla |
| macOS | `Demo.command` dosyasına çift tıkla |
| Terminal (hepsi) | `node demo.mjs` (ya da doğrudan `node demo.mjs m2`) |

Açılan pencerede modül numarasını (1–6) yaz. Demo tarayıcıda açılır.
İlk açılışta eksik paketler kurulur (internet gerekir).
Açık kalan bir demoyu Ctrl+C ile kapatabilirsin.

Başlatıcı, seçtiğin demonun kullanacağı portları tutan işlemleri kapatır, ardından demoyu açar.

## Demolar

| No | Sayfa | Ekranda ne var |
|---|---|---|
| 1 (M1) | http://localhost:7001 | Lobi, maç akışı, teslimat ve ceza, haritadan engel koyma, ayarlar ve etki grafikleri |
| 2 (M2) | http://localhost:7002 + telefonlar | Gerçek ağda telefon bağlama, hatalı mesajlar, admin komutları, LED tahtası, canlı ağ grafikleri |
| 3 (M3) | http://127.0.0.1:7003 | Beş girdi–çıktı slaytı, sürüş ve canlı şehir demosu |
| 4 (M4) | http://127.0.0.1:7004 + telefon | Beş girdi–çıktı slaytı ve gerçek telefon oyunu |
| 5 (M5) | http://localhost:5175/demo | M5-2 demo sayfası: gerçek admin paneli, senaryolar, grafikler |
| 6 (M6) | http://localhost:7006 + http://192.168.4.1 | ESP32 paneli (`M6-led-board/panel`) ve fiziksel tahta |

M1, M2 ve M6 sayfalarında iki sekme var: **Tanıtım** (girdi → modül → çıktı) ve **Demo**
(kategoriler; sıra yok, her girdi serbestçe verilir). Sunum kumandasındaki PageDown / PageUp
kategori değiştirir.

## M3 ve M4 senaryoları

M3 önce **Tanıtım** sekmesini açar. **Demo Senaryoları** sekmesinde Önceki ve Sonraki düğmeleri,
ok tuşları veya PageUp / PageDown ile beş slaytı gezebilirsin. Her çalıştırma kullanılan
fonksiyonları ve girdi–çıktı raporunu başlatıcı terminaline de yazar. **Demo** sekmesinde sürüş
ve canlı şehir bulunur.

Modül klasöründe `npm ci` ardından `npm run demo:web` aynı web sayfasını açar.
`npm run demo` terminalde beş senaryoyu, `npm run demo -- bots` yalnız bot senaryosunu çalıştırır.
Terminalde Enter ile adım adım sunmak için başlatıcıya `m3 --step` ver.
Senaryoların listesi [M3 README dosyasında](../M3-physics-traffic/README.md#module-demo).

M4 önce **Tanıtım** sekmesini açar. **Demo Senaryoları** sekmesinde ekran ve HUD, kontroller, ağ,
konum tahmini ve 3B sahne için girdi, fonksiyon akışı ve ölçülen çıktı gösterilir. **Demo** sekmesinde telefondan veya
bilgisayardan oynanabilir. `M4-player-client` klasöründe
`npm run demo:web` aynı sayfayı, `npm run demo` beş terminal senaryosunu çalıştırır.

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
4. M6: bilgisayarı `CilginKurye-Tahta` ağına bağla (şifre `kurye1234`).

## Bilinen sınırlar (sorulursa doğrusunu söyle)

- **M1:** oyun döngüsü bu demoya bağlı değil; gerçek parçaları (maç, teslimat, ceza, engeller,
  deprem) her tikte demo çağırır. Kendiliğinden çıkan engeller ve “oyuncunun önüne engel koy”
  gerçek M1 koduyla çalışır; motorların yeri ve yönü sahte hareketten gelir. Deprem gerçek M1
  koduyla çalışır; tahta bağlı sayılmaz (titreşim yok), el vurma olayını sayfadaki düğme taklit
  eder. Ayar grafikleri gerçek M1 sınıflarının ayrı bir kopyasıyla çizilir.
- **M2:** oyunun yerinde `M2-network/test/fakes/fakeM1.ts` var; ağ kötüleştirme yalnız tahta
  bağlantısında.
- **M3:** şehir planı modülün test verisidir. Bot senaryosu mevcut paket verme ve teslimat
  test düzeneğini kullanır.
- **M4, M5:** oyun sunucusu yerine modülün kendi sahte sunucusu.
- **M6:** ESP32 paneli firmware'in kopya çizim kodunu kullanır; motor ve sensör bağlı değil.

## Klasörler

```
demos/
  demo.mjs, Demo.bat, Demo.command   başlatıcı
  ortak/                             sayfa iskeleti, grafik, harita, küçük sunucu
  m1/ m2/ m6/                        demo sunucuları ve sayfaları
```

M3 senaryoları ve web sayfası `M3-physics-traffic/demo/`, M4'ünkiler
`M4-player-client/tools/demo/` içinde. M5 sayfası `M5-admin-panel/test/fake-server/` içinde.
