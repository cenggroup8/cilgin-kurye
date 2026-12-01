# Tahta paneli

ESP32 tek başına çalışır: kendi Wi-Fi ağını kurar, panel sayfasını sunar, animasyonları
kendisi oynatır. Sunucuya, internete ya da başka bir modüle ihtiyaç yoktur. Oyun programı
değildir; LED tahtasını göstermek ve denemek içindir. `../firmware` değişmez, bu klasör
kendi başına derlenir. Kesilmemiş 6 + 6 şeritli tahta içindir (zincir A GPIO16, zincir B
GPIO17).

## Yükleme ve bağlanma

```
pio run -d M6-led-board/panel -t upload
```

1. Telefondan `CilginKurye-Tahta` ağına bağlan. Şifre: `kurye1234` (yalnız tahtanın yerel
   ağı için; depo herkese açık olduğundan bu şifreyi başka yerde kullanmayın).
2. Tarayıcıda `http://192.168.4.1` adresini aç.

Tahtaya güç kaynağı sağında kalacak şekilde bakınca haritanın kuzeyi üsttedir.

## Sekmeler

- **Gösterim:** sakin dolaşım, teslimat yarışı, söndür, deprem (9 bölge, güç 1-10),
  parlaklık, hız, kurye sayısı, durum bilgisi.
- **Oyun:** oyun aşamaları, kazanan seçimi, "beni bul", motor düşürme, haritadan engel koyma.
  Oyun mantığı canlandırmadır: teslimatlar zamanla olur, motorlar engellerin içinden geçer.
- **LED testleri:** 10 test; her adımda tahtada ne yanması gerektiği yazar.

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
- Veri RMT (Adafruit NeoPixel) ile gönderilir. Elle bit bit süren çıkış kodunda bu tahtada
  rastgele yanan LED'ler görülmüştü; RMT ile kayboldu.
- Akım tahmini 3 A altında tutulur.
- Panelden yapılan ayarlar kart kapanınca sıfırlanır.
- Depremde etki yarıçapı gösterim için oyun kuralından geniştir (güç × 0,05 tahta birimi;
  oyunda güç × 0,02) ve deprem bitince yollar kapalı kalmaz.

## Kaynaklar

- `src/team/led/led_map_data_uncut.h`: Hasan Hüseyin'in ölçtüğü harita
  (`feat/m6-uncut-board`).
- Dolaşım ve yarış modları (`src/main.cpp`): aynı daldaki `tools/courier_sim` temel alındı.
- `src/team/`: M6 çizim kodunun kopyası; geri sayım flaşı ve bekleme yanıp sönmesi gibi
  etkiler sakinleştirildi. Ekibin kodu değişirse bu kopya kendiliğinden güncellenmez.
