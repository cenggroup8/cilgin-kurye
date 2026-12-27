# Kesilmemiş LED tahtası: LED haritası, tanımlar ve kurye simülasyonu

Bu belge, 6 yatay + 6 dikey kesilmemiş WS2812B şeritli tahtanın LED haritasını, kullanılan
tanımları, yapılan işleri ve en son çalışan simülasyon kodunu anlatır. Bir başkası bu belgeyi
ve aynı klasördeki dosyaları kendi Claude Code'una verdiğinde, tahtayı aynı şekilde
çalıştırabilmeli.

> **Claude Code için:** Önce "Hızlı başlangıç" bölümünü uygula. Haritayı elle değiştirme;
> kalibrasyon değişirse "Yeniden kalibrasyon" bölümündeki yolu izle. Kartta neyin
> yandığını göremezsin, kullanıcıya sor.

## 1. Donanım

| Konu | Değer |
|---|---|
| Kart | ESP32-D0WD-V3 DevKit (esp32dev), USB-seri çipi CP2102 (Windows'ta sürücü gerekir) |
| Şeritler | WS2812B, renk sırası **GRB**, 5 V harici güç kaynağı |
| Zincir A | 6 yatay şerit, DOUT→DIN ile yılan gibi bağlı, veri **GPIO16** (kartta RX2) |
| Zincir B | 6 dikey şerit, aynı şekilde, veri **GPIO17** (kartta TX2) |
| LED sayısı | A: 526, B: 526, toplam **1052** (şeritler 86–89 LED) |
| Toprak | Kaynağın eksisi, bütün şeritlerin GND'si ve ESP32 GND'si **tek noktada** birleşik olmalı |

Güç uyarıları: Kaynağın artısı ESP32'ye bağlanmaz. LED akımı ESP32 kartının üstünden
dönmemeli. Programlar akım tahminini 3–4 A altında tutar.

## 2. Koordinatlar ve tanımlar

Oyunun şehir planı (`contracts/city_plan.json`) ile aynı:

- **Kavşak (node)** `n_r_c`: satır `r` 0 (kuzey, üst) .. 5 (güney, alt), sütun `c` 0 (batı,
  sol) .. 5 (doğu, sağ). Kavşak numarası `r * 6 + c`.
- **Yatay yol** `h_r_c` (r 0–5, c 0–4): `(r, c)` ile `(r, c+1)` kavşakları arası. Numara `r * 5 + c` (0–29).
- **Dikey yol** `v_r_c` (r 0–4, c 0–5): `(r, c)` ile `(r+1, c)` kavşakları arası. Numara `30 + r * 6 + c` (30–59).
- Bir yolun **a ucu** batı ya da kuzey kavşağıdır, **b ucu** doğu ya da güney kavşağıdır.
  `t` yol üstündeki yerdir: 0 = a ucu, 1 = b ucu.
- Tahtada yer: `u = x / 500` (doğuya), `v = z / 500` (güneye), ikisi de 0–1.
- **Yol LED'leri:** iki kavşak LED'inin **arasındaki** LED'ler (kavşak LED'leri hariç).
- **Kavşak LED'leri:** her kavşakta biri yatay, biri dikey şeritte olmak üzere iki LED.
  Hiçbir yola ait değiller (`segment = -1`).
- **Depolar:** dört köşe kavşağının ikişer LED'i. Takım 0 mavi kuzeybatı (kavşak 0),
  takım 1 yeşil kuzeydoğu (kavşak 5), takım 2 mor güneybatı (kavşak 30), takım 3 sarı
  güneydoğu (kavşak 35).
- **`reversed`:** zincir sırası b ucundan a ucuna doğru artıyor demektir.
- **Şerit yönü (`dir`):** zincirde numaranın arttığı yön. `east` soldan sağa, `west` sağdan
  sola, `south` yukarıdan aşağı, `north` aşağıdan yukarı.

## 3. Ölçülen harita (kalibrasyon)

Kaynak dosya: `tools/make_led_map/uncut_board.json`, ölçüm tarihi 2026-12-27.
Tahtaya güç kaynağı sağında kalacak şekilde bakınca zincir A sol alttan başlar (alt satır, soldan
sağa), zincir B sağ üstten başlar (sağ sütun, yukarıdan aşağı). İkisi de yılan gibi gider.
1 Aralık ölçümü doğu-batı tersti; bazı LED'ler değişince 27 Aralık'ta 72 kesişim yeniden ölçüldü.

| Zincir | Sıra | Şerit | İlk | Son | Adet | Yön | Kesişimler (batıdan / kuzeyden 6 kavşak) |
|---|---|---|---|---|---|---|---|
| A | 1 | Satır 6 (h5) | 0 | 85 | 86 | east (soldan sağa) | 1, 18, 36, 53, 70, 85 |
| A | 2 | Satır 5 (h4) | 86 | 173 | 88 | west (sağdan sola) | 172, 155, 137, 119, 103, 86 |
| A | 3 | Satır 4 (h3) | 174 | 262 | 89 | east (soldan sağa) | 174, 192, 209, 227, 243, 260 |
| A | 4 | Satır 3 (h2) | 263 | 349 | 87 | west (sağdan sola) | 349, 331, 313, 296, 279, 263 |
| A | 5 | Satır 2 (h1) | 350 | 436 | 87 | east (soldan sağa) | 351, 368, 386, 403, 420, 436 |
| A | 6 | Satır 1 (h0) | 437 | 525 | 89 | west (sağdan sola) | 524, 507, 490, 473, 455, 440 |
| B | 1 | Sütun 6 (v5) | 0 | 85 | 86 | south (yukarıdan aşağı) | 1, 19, 36, 53, 70, 85 |
| B | 2 | Sütun 5 (v4) | 86 | 172 | 87 | north (aşağıdan yukarı) | 172, 154, 136, 119, 102, 86 |
| B | 3 | Sütun 4 (v3) | 173 | 261 | 89 | south (yukarıdan aşağı) | 175, 193, 211, 228, 245, 261 |
| B | 4 | Sütun 3 (v2) | 262 | 349 | 88 | north (aşağıdan yukarı) | 348, 330, 312, 295, 278, 262 |
| B | 5 | Sütun 2 (v1) | 350 | 436 | 87 | south (yukarıdan aşağı) | 350, 367, 384, 402, 419, 435 |
| B | 6 | Sütun 1 (v0) | 437 | 525 | 89 | north (aşağıdan yukarı) | 522, 504, 487, 470, 453, 437 |

Satır 1 en üst, Sütun 1 en soldur. Yollar 14–17 LED. Şerit uçlarında son kavşaktan sonra kalan
LED'ler (örneğin A 0, A 525, B 523–525) hiçbir şeye ait değildir ve yanmaz.

Not: Kalibrasyon sayfası ilk kayıtta yönleri varsayılan değerlerde bırakmıştı; kesişimler
doğru işaretlenmişti. Yönler kesişimlere göre çevrildi ve tahtada "Renk geçişi" ile
"Yollar sırayla" testleriyle doğrulandı.

## 4. Dosyalar

Depo: `cenggroup8/cilgin-kurye`.

| Dosya | Dal | Ne |
|---|---|---|
| `tools/make_led_map/uncut_board.json` | `main` | Ölçülen kalibrasyon (yukarıdaki tablo) |
| `tools/make_led_map/make-led-map.mjs` | `main` | JSON'dan `led_map_data_uncut.h` üretir (ekibin kesik şerit haritasını da üretir) |
| `M6-led-board/firmware/src/led/led_map_data_uncut.h` | `main` | Üretilmiş LED haritası: `kLeds[1052]`, `kSegments[60]`, `kChainLeds = {526, 526}`. Aynısı `M6-led-board/panel/src/team/led/` altına da yazılır |
| `M6-led-board/firmware/src/led/led_map.h` | `main` | `-DM6_UNCUT_BOARD` ile bu haritayı seçer |
| `M6-led-board/firmware/platformio.ini` | `main` | Ortamlar: `esp32dev` (ekibin, varsayılan), `uncut`, `uncut-demo` |
| `tools/courier_sim/` | `main` | **En son çalışan simülasyon**: teslimat yarışı |
| `tools/led_calibration/` | `tools/led-grid-test` | Kalibrasyon aracı: `index.html` (Web Serial) + `firmware/` |

Depo olmadan kullanmak için hazırlanan paket (`cilgin-kurye-led-paketi`):

| Paketteki yer | Ne |
|---|---|
| `BENIOKU_CLAUDE.md` | Bu belge |
| `kalibrasyon/uncut_board.json` | Ölçülen kalibrasyon |
| `kalibrasyon/led_calibration.h` | Kalibrasyon sayfasının C++ çıktısı (`namespace calib`: `kRows`, `kCols`, `kSegments`, `kNodes`, `ledOnSegment`); oyun haritasından bağımsız, tek başına kullanılabilir |
| `harita/led_map_data_uncut.h` | Oyunun LED haritası (`led::mapdata`) |
| `kurye_simulasyonu/` | En son simülasyon, harita `src/` içinde, tek başına derlenir |
| `kalibrasyon_araci/` | Kalibrasyon sayfası ve programı |
| `oyun_entegrasyonu/feat-m6-uncut-board.patch` | Oyun koduna yapılan değişikliklerin tamamı; `main` üzerine `git apply` ile uygulanır |
| `oyun_entegrasyonu/make-led-map.mjs` | Harita üreteci (testiyle birlikte) |

Haritanın C++ yapısı (`namespace led::mapdata`):

```cpp
struct LedRow { uint8_t chain; uint16_t index; int8_t segment; int8_t store; uint8_t t; uint16_t u, v; };
// kLeds: önce zincir A'nın 526 LED'i, sonra zincir B'nin 526 LED'i, zincir sırasıyla.
// segment: 0-59 yol, -1 kavşak / depo / şerit ucu. store: 0-3 depo, -1 değil.
// t: 0-255 (a ucundan b ucuna), u, v: 0-65535 (tahtada yer).
struct SegmentRow { uint16_t first; uint8_t count; bool reversed; };
// kSegments[s]: yolun LED'leri kLeds[first .. first+count-1].
```

Bir yolun `t` yerindeki LED'i:
`k = round(t * (count + 1)) - 1`. `k < 0` ise a kavşağı, `k >= count` ise b kavşağıdır.
Diğer durumlarda LED `reversed ? first + count - 1 - k : first + k` olur.

## 5. Hızlı başlangıç

Gerekenler: PlatformIO (`pip install platformio`), Node.js 20+ (harita üretmek için), CP2102
sürücüsü. Windows'ta kart COM portu olarak görünür (örnek: COM8). Yüklemeden önce açık seri
monitörleri kapat (Arduino IDE, kalibrasyon sayfası): port aynı anda tek programda açık
olabilir.

```
git switch main
git pull
pio run -d tools/courier_sim -t upload --upload-port COM8
pio device monitor -d tools/courier_sim -p COM8
```

Başarılı açılışta seri port şunu yazar:
`kurye simulasyonu: 1052 LED, 60 yol, 36 kavsak. Mod: teslimat yarisi.`

Depo olmadan: paketin `kurye_simulasyonu/` klasörü kendi başına derlenir (harita dosyası
`src/` içinde):
`pio run -d kurye_simulasyonu -t upload --upload-port COM8`

## 6. Kurye simülasyonu (en son deneme)

Oyun programı değildir, tahtanın ve haritanın gösterimidir.

- **`yaris` (varsayılan):**
  - Her takımın bir yolda kendi renginde yanıp sönen paketi var.
  - Takımın iki kuryesi pakete en kısa yoldan (Dijkstra) yarışır. Önce varan teslim eder,
    yeni paket başka yolda çıkar.
  - Ara sıra bir yol 10–18 saniye kapanır (sönük kırmızı, kayan çizgi). Kuryeler etrafından
    dolaşır; başka yol yoksa içinden yavaşça geçer.
  - Teslimatta paket noktasından takım renginde büyüyen bir ışık halkası yayılır.
  - Her 60 saniyede en çok teslimat yapan takımın rengi kendi köşesinden tahtaya dalga
    olarak yayılır, sonra puanlar sıfırlanır.
- **`serbest`:** kuryeler rastgele dolaşır.
- **Her iki modda:** boş yollar sönük kalır, depolar hafif yanar, kavşak LED'leri kurye
  geçerken yanar.

Seri komutlar (115200): `mod yaris|serbest`, `kurye <1-16>`, `hiz <10-400>` (yüzde),
`parlaklik <5-100>`, `durum`. Teslimatlar ve tur sonucu seri porta yazılır.

Çıkış: iki zincir aynı anda, GPIO yazmaçlarıyla bit bit gönderilir (240 MHz'de 1,25 µs/bit).
Bir kare yaklaşık 16 ms sürer. Bu sırada kesmeler kapalıdır, seri komutlar kısa tutulmalıdır.

## 7. Oyun programı (M6 firmware) bu tahtayla

```
cd M6-led-board/firmware
pio run -e uncut -t upload          # oyun programı, bu tahtanın haritasıyla
pio run -e uncut-demo -t upload     # sunucusuz demo oyun
```

`pio run` tek başına ekibin kesik şerit düzenini derler (değişmedi). Demo moddaki kırmızı
yollar oyunun **engelleridir** (yoğun trafik, yol çalışması, kaza), harita hatası değil.
Konsolda `test segment <0-59>` tek bir yolu yakar: a ucu kırmızı, b ucu mavi.

Testler (Linux/WSL):

```
cd M6-led-board/firmware/test/led && make test    # iki harita için de LED testleri
node --test tools/make_led_map/make-led-map.test.mjs
node tools/make_led_map/make-led-map.mjs --check
```

## 8. Yeniden kalibrasyon

1. Kalibrasyon programını yükle: `pio run -d tools/led_calibration/firmware -t upload`
   (`tools/led-grid-test` dalında).
2. `tools/led_calibration/index.html` dosyasını Chrome ya da Edge ile aç ve
   "ESP32'ye bağlan" düğmesine bas.
3. **1. Şerit sınırları:** her şeridin son LED'ini Enter ile işaretle. Satır/sütun ve
   **veri yönünü** tahtaya göre düzelt: kırmızı LED şeridin ilk LED'idir.
4. **2. Kesişimler:** her şeritte 6 kesişimi işaretle. Mavi LED, karşı şeritteki eşini gösterir.
5. **3. Dene:** "Renk geçişi" her şeritte soldan sağa ya da yukarıdan aşağı kırmızıdan mora
   gitmeli. "Yönleri kesişimlere göre düzelt" düğmesi çıkarsa bas.
6. **4. Konfigürasyon:** JSON'u indir.
7. JSON'u `tools/make_led_map/uncut_board.json` üstüne koy ve
   `node tools/make_led_map/make-led-map.mjs` çalıştır. Sonra testleri çalıştırıp
   programı yeniden yükle.

## 9. Bilinen durumlar

- Kurulu tahta budur ve `uncut` ile derlenir (M6 kararı, #54). Kesik şerit haritası da
  kalıyor: `pio run` tek başına onu derler (60 × 13 + 4 × 2 = 788 LED,
  `M6-led-board/hardware/strip_layout.json`).
- Kalibrasyon aracı henüz `main`'de değil, `tools/led-grid-test` dalında (#130, taslak).
- Oyun programında en uzun döngü bu tahtada yaklaşık 20 ms. Kesik tahtada 15,9 ms idi,
  daha fazla LED gönderildiği için uzadı.
- Bu harita ile M6-4'ün `test_m64` testinde 2 kontrol tutmuyor: yollardaki LED sayısı çift
  olduğu için yolun tam ortasında LED yok. Bu testin varsayımı; `make test` o testi bu
  haritayla çalıştırmaz.
- Simülasyonda puanlar eşitse turu listedeki ilk takım kazanır (mavi, yeşil, mor, sarı).
- Hareket sensörü takılı değilse oyun programı açılışta `motion sensor: not found` yazar.
  Bu beklenen bir durumdur.
