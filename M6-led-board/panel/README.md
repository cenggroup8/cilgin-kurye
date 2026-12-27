# Tahta paneli

ESP32 tek başına çalışır: kendi Wi-Fi ağını kurar, panel sayfasını sunar, animasyonları
kendisi oynatır. Sunucuya, internete ya da başka bir modüle ihtiyaç yoktur. **Sunucu modunda**
(aşağıda) ayrıca oyun sunucusuna bağlanır ve gerçek oyunu gösterir (I10, #165). `../firmware` değişmez, bu klasör
kendi başına derlenir. Kesilmemiş 6 + 6 şeritli tahta içindir (zincir A GPIO16, zincir B
GPIO17).

## Yükleme ve bağlanma

```
pio run -d M6-led-board/panel -t upload
```

1. Telefondan `CilginKurye-Tahta` ağına bağlan. Şifre: `kurye1234` (yalnız tahtanın yerel
   ağı için; depo herkese açık olduğundan bu şifreyi başka yerde kullanmayın).
2. Panel kendiliğinden açılır (telefon "ağda oturum aç" diye sorabilir). Açılmazsa tarayıcıda
   `http://192.168.4.1` adresini aç.

Tahtaya güç kaynağı sağında kalacak şekilde bakınca haritanın kuzeyi üsttedir.

## Sekmeler

- **Gösterim:** sakin dolaşım, teslimat yarışı, söndür, deprem (9 bölge, güç 1-10),
  parlaklık, hız, kurye sayısı, durum bilgisi.
- **Oyun:** oyun aşamaları, kazanan seçimi, "beni bul", motor düşürme, haritadan engel koyma.
  Oyun mantığı canlandırmadır: teslimatlar zamanla olur, motorlar engellerin içinden geçer.
- **LED testleri:** 10 test; her adımda tahtada ne yanması gerektiği yazar.

## Takım istasyonları

Sunucudan gelen oyunda her takımın köşesinde köşe LED'i ve iki yola doğru üçer LED takım renginde
yanar. Yol kapansa da görünür, kuryeler ve teslimat noktaları üstüne çizilir (testi: `test/test_station.cpp`).

## Vuruş sensörleri (Sensörler sekmesi)

İki MPU-6050 aynı I2C hattında: SDA GPIO21, SCL GPIO22, 3,3 V. AD0'ı GND'de olan 0x68,
3,3 V'ta olan 0x69'dur. Sensörler tahtanın altında; panel 0x68'i sağ üst (kuzeydoğu), 0x69'u
sol alt (güneybatı) köşe sayar. Sağ üste vurunca nokta sol altta çıkıyorsa "Köşeleri değiştir".

- Okuma ayrı bir görevde, saniyede 250 kez, I2C 100 kHz (uzun kablolarda 400 kHz okumaları bozdu) (`src/hit_sensor.*`); LED çizimi onu yavaşlatmaz.
- Vuruş: yerçekimi çıkarılmış sarsıntı, oda gürültüsünün katını (hassasiyet) ya da en küçük
  eşiği geçince 60 ms ölçülür, sonra 350 ms beklenir. Güç: `5 + 2 · log2(tepe / 1 g)`, 0-10.
- Yer, kalibrasyonsuz: iki köşedeki enerji oranından, yalnız sağ üst - sol alt köşegeni
  üzerinde. İki köşe sensörü köşegenin iki yanını ayıramaz.
- Yer, kalibrasyonlu: haritada hedef seç, tahtada o noktaya birkaç kez vur (9 hedef). Her
  vuruşun parmak izi (enerji oranı, iki sensörün ilk eğilme yönü, varış farkı) flaşa kaydedilir;
  yeni vuruş en yakın 4 kaydın ağırlıklı ortalamasına konur.
- "Vuruşta deprem" açıkken vuruş, bulunan yerden ve gücüyle LED depremini başlatır.
- Seri port: `vurus` komutu iki sensörün anlık değerlerini yazar; her vuruş da yazılır.

## Sunucu modu (oyun sunucusuna bağlanma)

Gösterim sekmesi, "Oyun sunucusu" bölümü:

1. **Wi-Fi ağı:** listeden sunucunun bilgisayarının bağlı olduğu ağa dokun, şifresini yaz, "Bağlan".
   Sunucu modu kendiliğinden açılır. Bağlanırken panel birkaç saniye kopabilir.
   Tahta 10 sn sunucuya bağlı kalınca ve panel ağında telefon yoksa kendi ağını
   (`CilginKurye-Tahta`) kapatır: ESP32 daha az yayın yapar, daha az akım çeker. Oyun sırasında
   panel, oyun ağından tahtanın adresiyle açılır (`http://<tahtanın IP'si>`). Sunucu 10 sn
   bulunamazsa tahtanın ağı yeniden açılır.
2. Tahta sunucuyu ağda kendisi bulur (UDP yayını, port 47100); bilgisayarın IP'sini yazmak
   gerekmez. Bulana kadar LED'lerde "aranıyor" görünümü vardır. Sunucu modu açılışta da açık kalır;
   başka bir gösterim modu seçince kapanır.

Tahta bağlandığı ağları hatırlar (en çok 8, flaşta). Açılışta ya da bağlantı kopunca son ağı dener,
olmazsa etrafı tarar ve görünen kayıtlı ağlara sırayla bağlanır. Bağlı olduğu ağda 30 sn sunucu
bulamazsa ve panele bağlı telefon yoksa görünen diğer kayıtlı ağa geçer. Yanlış şifre kaydedilmez.
Listede olmayan ağ (gizli ağ) ve yedek sunucu adresi "Elle yaz" bölümündedir. Yedek adres yalnız
ağ, tahtanın yayınını geçirmiyorsa gerekir. Kod: `src/wifi_join.*`, ağ seçimi `src/wifi_list.h`
(bilgisayarda testi: `make -C M6-led-board/panel/test test`). ESP32 yalnız 2,4 GHz ağları görür.

Sunucu modunda:
- LED'ler sunucunun gönderdiği oyunu ekibin çizim koduyla (`src/team/led`) gösterir.
  Parlaklık admin panelindeki `board.brightness`'tır.
- Tahtaya vuruş sunucuya deprem olayı olarak gider (güç, bölge, yer, güven); deprem
  sunucudan gelen durumla LED'lere gelir. Panelin kendi depremi başlamaz.
- Admin panelinden deprem verilince sunucu titreşim komutu gönderir: motorlar (anahtar
  açıksa) komutun gücü ve süresiyle döner, tahta "motor" olayını hemen sunucuya bildirir ve
  deprem oyunda başlar. Anahtar kapalıysa motorlar dönmez ama olay yine gider.
- Sunucu bağlantısı koparsa motorlar hemen durur, tahta yeniden arar.
- Saniyede bir durum raporu (kare hızı, Wi-Fi gücü, akım, bellek, eksik sensör) ve saniyede
  10 sarsıntı örneği (admin'in sismik grafiği) gider.

Bağlantı kodu ekibin M6-1 kodunun kopyasıdır: `src/team/link` = `../firmware/src/link`
(77240d7). Orada değişirse buraya da kopyalanmalı.

Seri port: `wifi <ad> <şifre>` (yalnız ad: kayıtlı ya da şifresiz ağ), `aglar`, `unut <ad>`, `sunucu ac`, `sunucu kapa`,
`sunucu yedek <ip>`; `durum` sunucu bağlantısını da yazar.

Sunucu tarafı: `server/` (`npm start`, `BOARD_PORT` varsayılan 47100).

**Tahta yoksa:** `sim/` aynı kodu bilgisayarda çalıştırıp tahtayı tarayıcıda gösterir
(sanal tahta, `sim/README.md`).

## Titreşim motorları

İki motor tek çıkışta: GPIO25 (PWM, 1 kHz). Motorlar pine doğrudan değil, bir transistör ya da
MOSFET üzerinden bağlanır; motor uçlarında ters bağlı diyot (1N4007) olur. ESP32 pini motor
akımını veremez.

Gösterim sekmesi, "Motorlar" bölümü:
- **Motorlar: açık / kapalı** (açılışta açık). Açıkken her deprem (panelden, seri porttan ya da
  vuruştan) motorları da çalıştırır: duran motor yerinden kopsun diye önce 0,8 sn ileri-geri
  sarsılır, 0,4 sn tam güçle ileri döner (`src/motor_kick.h`), sonra depremin
  gücüne göre en yüksek gücün %70-100'ü arasında döner, deprem bitince durur.
- **Motoru test et (3 sn):** anahtardan bağımsız, en yüksek güçte; tekrar basınca durur.
- **Motor gücü:** %20-100, en yüksek güç.

Motorlar dönerken ve durduktan sonra 1 sn vuruş aranmaz ve oda gürültüsü öğrenilmez; grafik
titreşimi göstermeye devam eder. Böylece motorların salladığı tahta yeni bir deprem başlatmaz.
Seri port: `motor ac`, `motor kapa`, `motor test`, `motor guc <20-100>`.
Tahta sebepsiz parlarsa `izle`: gönderilen ışık aniden değişirse yazar (`izle kapa` ile biter).

Tahta donar ya da yeniden başlarsa: her açılışın nedeni flaşta kalır. `/durum` içindeki `acilis`
(seri portta `durum`) açılış sayısını ve son 8 nedeni yazar, en yenisi başta: `guc` elektrik
gidip geldi (EN düğmesi, USB'den yükleme ve seri portu açmak da böyle görünür), `voltaj` besleme
düştü, `cokme` program hatası, `takilma` program 15 sn takıldı ve kart kendini yeniden başlattı.

Arduino IDE ile: `panel` klasörünü aç (`panel.ino`), kart "ESP32 Dev Module" (ek
kütüphane gerekmez). Kod `src/` altındadır, IDE onu kendisi derler.

## Durum (1 Aralık 2026)

Tahtada denendi ve çalışıyor: Wi-Fi paneli, gösterim modları, geri sayım, engeller,
duraklatma ve bitiş, deprem animasyonu (oyun sırasında da), LED testleri.

### Donanım eklenince tekrar test edilecek

**Titreşim motorları ve MPU-6050 sensörü henüz bağlı değil.** Deprem modu şu an yalnız
LED animasyonudur. Motor ve sensör kodu bu panelde henüz yok; eklenmesi gerekiyor
(ekibin kodu `../firmware/src/quake/` altında). Donanım eklenince:

- [ ] Deprem modu baştan test edilecek: animasyon motorlar çalışırken de düzgün mü, süre
      bitince motorlar ve ışıklar duruyor mu.
- [ ] Sensör test edilecek: tahtaya vurunca deprem doğru bölgeden başlıyor mu.
- [ ] Motorlar çalışırken rastgele yanma, kartın yeniden başlaması ya da Wi-Fi kopması var mı.

## Bilinen durumlar

- 1. sütunun ucunda B 86 numaralı LED'i kopyalayan fazla bir LED var (büyük ihtimalle
  kablolama). Çözüm: üstünü bantlamak.
- Veri RMT ile gönderilir (`src/strip_out.h`; Wi-Fi gecikmesine karşı 4 kat bellek). Elle bit bit süren çıkış kodunda bu tahtada
  rastgele yanan LED'ler görülmüştü; RMT ile kayboldu.
- Akım tahmini 3 A altında tutulur.
  Sunucu modunda pay sırası (`src/boost.h`): oyuncular ve noktalar, yol ve engeller, deprem halkası;
  deprem sürerken akımın %60'ı halkaya ayrılır. Yoksa üst üste depremlerden sonra halkaya ışık kalmaz.
- Panelden yapılan ayarlar kart kapanınca sıfırlanır.
- Depremde etki yarıçapı gösterim için oyun kuralından geniştir (güç × 0,05 tahta birimi;
  oyunda güç × 0,02) ve deprem bitince yollar kapalı kalmaz.

## Kaynaklar

- `src/team/led/led_map_data_uncut.h`: Hasan Hüseyin'in ölçtüğü harita, 27 Aralık'ta tahtada yeniden ölçüldü.
  Elle değiştirme: `tools/make_led_map/uncut_board.json`'dan `node tools/make_led_map/make-led-map.mjs` üretir.
- Dolaşım ve yarış modları (`src/main.cpp`): aynı daldaki `tools/courier_sim` temel alındı.
- Lobi: her hangardan sokaklara takım renginde ışık yayılır, oyuncusu gelen takımın bölgesi daha parlaktır.
  Geri sayım: karelerden oluşan kalın kırmızı 3, 2, 1 (1,6 sn), geri kalan bütün sokaklar beyaz; her rakamda motorlar
  0,9 sn titrer. Sonra renkler ortadan hangarlara yayılır (1,2 sn, motorlar hep titrer) ve oyun başlar (`drawLobby`, `drawCountdown`).
- Teslim noktası: oyuncusunun renginde tek LED, bildirim ışığı gibi çakar: 5 hızlı çakış, 3 hızlı çakış, ara
  (saniyede 7). Aralarda kısık yanar (`flickOn`, `drawPoints`).
- `src/team/`: M6 çizim kodunun kopyası; geri sayım flaşı ve bekleme yanıp sönmesi gibi
  etkiler sakinleştirildi. Ekibin kodu değişirse bu kopya kendiliğinden güncellenmez.
