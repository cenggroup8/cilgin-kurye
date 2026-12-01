# 4 Aralık demosu: M2-3, M5-2, M6-3 (Hasan Hüseyin)

Demoda her modül tek başına, komşuları yerine sahte veriyle çalışır (#21). Her paket için:
ne girdi verdiğimiz, ne çıktı aldığımız ve bunu gösteren komut. Komutlar depo kökünden
verilmiştir. Hepsi 1 Aralık'ta temiz bir `main` kopyasında denendi.

## Demodan önce (bir kez)

```
git switch main
git pull
cd M2-network && npm ci && cd ..
cd M5-admin-panel && npm ci && cd ..
```

- M6 testleri ve demosu Linux ya da WSL'de çalışır (`make`, `c++`).
- M2'de eski bir `dist/` klasörü varsa `npm test` orada eski derlenmiş testleri de çalıştırır
  ve hata verir. Demo bilgisayarında `M2-network/dist` klasörünü silin ya da `npm test`
  yerine `npx vitest run --exclude "dist/**"` kullanın.
- Windows bazı UDP port aralıklarını ayırır (`netsh int ipv4 show excludedportrange protocol=udp`).
  M2-4'ün tahta bağlantısı testleri rastgele port seçtiği için ara sıra `bind EACCES` ile
  düşebilir; testleri bir kez daha çalıştırmak yeter. Demo komutlarını etkilemez.

## M2-3: durum yayını, ping ve ölçümler

**Komut:** `cd M2-network` ve `PING_DELAY_MS=80 npm run demo:broadcast` (10 saniye).
PowerShell'de: `$env:PING_DELAY_MS=80; npm run demo:broadcast`.

| Girdi | Çıktı |
|---|---|
| Sahte M1, saniyede 30 kez oyun durumu üretir (8 oyuncu, 20 NPC araba, skorlar, engel) | Her telefon her durumu aldı (ör. 300/300, kaçan 0); durum yaklaşık 2,8 kB, kodlaması 1 ms’nin altında |
| 8 bot telefon, saniyede 10 kez kontrol gönderir | Sahte M1'e telefonlardan gelen mesaj sayısı (kontroller ve "Beni bul") |
| Botlar pinge kasıtlı olarak 80 ms geç cevap verir (eklenen gecikme) | Ölçülen ping yaklaşık 82–95 ms; aradaki fark ağ ve olay döngüsü. Jitter yaklaşık 2–3 ms |
| Bir admin sayfası `/ws/admin` üzerinden bağlanır | Admin saniyede yaklaşık 10 durum ve saniyede 2 ölçüm mesajı alır |

**Anlatılacaklar:**
- Bir tick'in durumu bir kez kodlanır, bütün telefonlara aynı baytlar gider.
- Ping saniyede iki kez atılır. RTT, jitter (RFC 3550 yumuşatması), saat farkı, fps ve
  telefonun son aldığı durum ölçülür.
- Admin'e daha küçük bir durum saniyede 10 kez gider. Bağlantı koparsa `snapshot_get` ile son
  iki dakikanın ölçümleri yeniden gönderilir.

**Uzun deneme (isteğe bağlı):** `DEMO_SECONDS=600 PING_DELAY_MS=80 npm run demo:broadcast`.

## M5-2: parametre yöneticisi ve sahte sunucu

**Terminalde girdi/çıktı:** `cd M5-admin-panel` ve `npm run demo:params`.

| Girdi | Çıktı |
|---|---|
| Formda `abc` | Gönderilmez, form "Sayı girin" der |
| Formda sınır dışı değer (ör. 20, sınır 0–15) | Gönderilmez, "0 ile 15 arasında olmalı" |
| Formda `4,5` | 4.5 olarak gönderilir (virgül ondalık sayılır) |
| `param_set game.penalty_s = 4` | `reply ok`, bütün admin sayfaları yeni değeri alır |
| Formu atlayıp sınır dışı değer | `reply out_of_range`, sayfa "Sunucu değeri sınır dışı buldu" der, eski değer kalır |
| Bilinmeyen parametre adı | `reply unknown_param`, "Sunucu bu parametreyi tanımıyor" |
| MessagePack olmayan baytlar | `{error bad_message}`, sahte sunucu çalışmaya devam eder |
| Admin bağlantısı kopar, sayfa yeniden bağlanır | Snapshot'ta yeni değer ve son iki dakikanın ölçümleri var |
| `param_reset` | Başlangıç değerleri geri gelir |

**Demo sayfası (önerilen):** `npm run fake-server`, tarayıcıda `http://localhost:5175/demo`.
Solda gerçek M5 paneli, sağda "Girdi → Çıktı" paneli:
- **Senaryolar:** parametre değiştir, sınır dışı değer, bilinmeyen parametre, seçili
  oyuncuya gecikme ya da kayıp ekle, sıfırla, deprem, önüne kaza, yol kapat, duraklat ve devam,
  yanlış aşama, admin bağlantısı kopar, tahta bağlantısı kopar ve geri gel. Her düğmenin
  üstünde beklenen sonuç yazar.
- **Olaylar:** panel ile sunucu arasındaki her mesaj GİRDİ (demo ya da panel) ve ÇIKTI olarak
  yazılır. Solda panelde bir şeye tıklamak da burada görünür.
- **Son adım ve kırmızı çerçeve:** her senaryodan sonra sağ üstte girdi, sunucunun cevabı ve
  panelde değişen yer yazılır. Panel o sayfaya geçer ve değişen kutu kırmızı çerçeveyle işaretlenir.
  Reddedilen bir girdide değişmeden kalan kutu turuncu kesikli çerçeve alır.
- **Tek sayfa:** demo sayfasını aynı anda yalnız bir tarayıcı sekmesinde açın. İki admin sayfası
  birbirini düşürür (panelde "Başka yönetici bağlandı").
- **Grafikler:** seçili oyuncunun ping ve kaybı (ör. 75 + 75 ms gecikme ile ping yaklaşık
  7 ms'den 157 ms'ye çıkar), takım skorları.

**Sadece panel:** `npm run fake-server`, tarayıcıda `http://localhost:5175`, sonra
"Parametreler". Kayıtlı oyun oynarken bir değer değiştirin ve yanlış bir değer deneyin.
- Bağlantı kopması: `curl -X POST http://localhost:5175/fake/disconnect`
- Tahta bağlantısı kopması: `curl -X POST "http://localhost:5175/fake/board?on=0"` (`on=1` geri getirir)

**Anlatılacaklar:**
- Formlar yalnız parametre listesinden kurulur. M1-5'e yeni bir parametre eklenince formda
  da çıkar.
- Sayfa, M1-5 ile aynı kontrolleri göndermeden önce yapar.
- Sahte sunucu, aynı seed ile hep aynı kayıtlı oyunu oynatır.

## M6-3: LED haritası, son işlem ve çıkış, durum ve ayarlar

**Bilgisayarda (kart gerekmez):** `cd M6-led-board/firmware/test/led` ve `make demo`.

| Girdi | Çıktı |
|---|---|
| Yol 0 (`h_0_0`), t = 0,5 | LED 8: zincir A, sıra 8, GPIO16 |
| Yol 45 (`v_2_3`), t = 0 | Zincir B'de bir LED, GPIO17 |
| Tahtada bir yer (u 0,5, v 0,42) | En yakın yol LED'i (yol 12) |
| Takım 0'ın deposu | 2 LED |
| Olmayan yol 60 | `kNoLed`, hiçbir şey çizilmez |
| Turuncu (255, 128, 0), parlaklık 1 | (255, 56, 0): gamma 2.2 |
| Aynısı, parlaklık 0,5 | (128, 28, 0) |
| Bütün LED'ler tam beyaz, `max_ma` 4000 | Tahmin yaklaşık 48 A'dan 4000 mA altına iner |
| Tam beyaz, `max_ma` 500 (boştaki akımdan az) | Bütün LED'ler söner |
| Yol 0 kırmızı, yol 45 mavi, saniyede 60 kare | Zincir A 398, zincir B 390 LED; doğru LED'ler doğru renkte, yaklaşık 60 fps |
| Konsolda `set wifi_ssid ...`, `set wifi_pass short`, `save`, `test segment 12`, `test segment 60`, `show` | Sırasıyla: ok, hata (8–63 karakter), kaydedildi, test deseni açık, hata (0–59), ayarlar |

**Testler:** `make test` (LED ve M6-4, 3400'den fazla kontrol).

**Kartta:**
- `pio run -d M6-led-board/firmware -t upload`, sonra 115200 baud seri konsol.
- `show` ayarları gösterir, `test pieces` ve `test segment 5` test desenlerini yakar,
  `test off` oyuna döner, `loop` en uzun döngü süresini verir.

**Anlatılacaklar:**
- LED tablosu şehir planından ve şerit düzeninden bir script ile üretilir (`--check` eski
  olup olmadığına bakar).
- Renkler gözün algısına göre gamma ile düzeltilir, sonra parlaklık uygulanır.
- Güç sınırı akımı tahmin eder ve gerekirse bütün resmi aynı oranda kısar; renk oranı korunur.
- İki zincir aynı anda gönderilir. Durum raporunda `fps`, `ma_est` ve `err` vardır.

Kesilmemiş tahta (6 + 6 uzun şerit) için ayrı harita `feat/m6-uncut-board` dalındadır
(`docs/uncut-board-handoff.md`). Demoda hangi tahta düzeninin kullanılacağı M6 ekibinin kararıdır.
