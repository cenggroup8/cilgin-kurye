# Deprem motoru (titreşim motoru) parçaları

3–6 V DC motoru (130 tipi, 20 × 15 × 25 mm, mil 2 × 9 mm) titreşim motoruna çeviren iki baskı
parçası. Oyun tahtasının altına, dört köşeye birer tane (bölge 0, 2, 6, 8). Motorlar
`pins_and_power.md`'deki gibi L293D motor shield'e bağlanır; yazılım (M6-2) değişmez:
`V` komutundaki `duty` motorun hızını, yani titreşimin şiddetini belirler.

| Dosya | Parça | Adet |
|---|---|---|
| `eccentric_weight.stl` | Mile takılan dengesiz ağırlık | 4 |
| `motor_mount.stl` | Motoru tahtanın altına vidalayan yatak ve koruma | 4 |
| `fit_test.stl` | Önce basılacak ölçü test parçası (5 mm kalın, ~10 dk) | 1 |
| `make_parts.py` | İki parçayı üreten Blender betiği; ölçüler en üstte | |
| `check_fit.py` | Parçaların motor, tahta ve birbiriyle çakışmadığını STL üzerinde ölçer | |
| `render_preview.py` | Önizleme resimleri | |

Ölçüleri değiştirmek için `make_parts.py`'nin başındaki sayıları düzenleyip çalıştırın:
`blender --background --python make_parts.py`

## Ölçüler

- Mil ekseni tahtanın 20 mm altında. Ağırlığın yarıçapı 15 mm, tahta ile arasında 5 mm
  boşluk kalır (plaka ağırlığın üstünde açıktır).
- Koruma duvarları ağırlığın iki yanında; ucu ve tahtadan uzak tarafı açık. Ağırlık mile açık
  uçtan takılır ve dönerken görünür. Ağırlık ile duvarlar arasında 3 mm boşluk var.
- Yatak 65 × 49 mm, tahtadan 39 mm aşağı sarkar (tahta yerden 12 cm yukarıda, altında yer çok).
- Ağırlık 30 × 20 × 7 mm.

## Önce ölçü testi

`fit_test.stl` içinde gerçek parçalarla aynı ölçülerde motor tüneli, mil deliği (2,0 mm),
M2 ve M3 delikleri, M3 somun yuvası ve M5 deliği var. Basıp deneyin:

| Deneme | İyi | Değilse `make_parts.py`'de |
|---|---|---|
| Motor tünele elle girer, M3 vidalar sıkınca oynamaz | girer, sıkınca tutar | girmiyorsa `FIT_ROUND` / `FIT_FLAT` +0,2; sıkınca hâlâ oynuyorsa −0,2 |
| Mil, mil deliğine zorla girer | sıkı | girmiyorsa 2 mm matkap ya da `SHAFT_HOLE` 2.1; boşsa 1.9 |
| M3 somun yuvaya oturur | oturur | `M3_NUT_AF` 5.7 → 5.9 |
| Cıvatalar deliklerden geçer | geçer | ilgili `_HOLE` / `_D` değerini 0.2 büyütün |

Motorun önündeki yatak çıkıntısı 3 mm'den uzunsa `GAP_FACE` değerini büyütün (şimdi 2 mm, ağırlıktaki
cep 1,2 mm). Değiştirdikten sonra betiği çalıştırınca yeni STL'ler çıkar.

## Baskı

| Parça | Yön | Ayar |
|---|---|---|
| Yatak | Plaka tablada (dosyadaki gibi) | PETG (PLA da olur), 0,2 mm katman, 4 duvar, %30 dolgu, destek gerekmez |
| Ağırlık | Düz yüzü tablada (dosyadaki gibi) | PETG, **%100 dolgu**, destek gerekmez |

Mil deliği 2,0 mm çizildi; yazıcılar küçük delikleri yaklaşık 1,8 mm basar, böylece mile sıkı geçer. Girmezse 2 mm
matkapla açın. Ağırlığı asıl tutan M2 yan vidadır.

## Malzeme (bir köşe için)

| Ne | Adet | Nerede |
|---|---|---|
| 3,5 × 16 havşa başlı ahşap vidası | 4 | yatağı tahtaya (tahta 20 mm, vida 12 mm girer) |
| M3 × 16 cıvata + M3 somun | 2 | motoru sıkıştırma kulakları |
| M2 × 4 cıvata + M2 somun | 1 | ağırlığı mile kilitleyen yan vida |
| M5 × 6 cıvata + M5 somun | 1 | ağırlığa ek kütle (isteğe bağlı, aşağıya bakın; 8 mm'lik cıvata motora doğru taşar) |
| 0,1 µF seramik kondansatör | 1 | motor uçlarına, gürültüye karşı |

## Montaj

Sıra önemli: ağırlık motor tünelinden geçmez, bu yüzden motor yatağa **ağırlıksız** girer.

1. Motor uçlarına 0,1 µF kondansatörü ve kabloları lehimleyin, kabloları burun.
2. Motoru yatağın tüneline arkadan sürün: düz yüzleri plakaya ve uzak tarafa bakar, mil koruma
   duvarlarının arasına çıkar.
3. İki M3 cıvatayla kulakları sıkın; yarık kapanır ve motor sıkıca tutulur.
4. M2 somunu ağırlığın üst yüzündeki yarığa bırakın, M2 vidayı göbeğin yanından hafifçe takın.
5. Ağırlığı açık uçtan mile, motor yüzüne 2 mm kalacak şekilde itin (cepli yüzü motora bakar; cep ön
   yatak çıkıntısını içine alır, 3 mm'ye kadar uzun çıkıntı değmez). Mil ucu ağırlığın dış yüzüyle
   hizalı olsun. M2 vidayı sıkın; isterseniz bir damla japon yapıştırıcısı. Ağırlık elle çevirince
   serbest dönmeli.
6. Kütle: önce **cıvatasız** deneyin (dengesizlik yaklaşık 20 g·mm, hazır 180 titreşim motoruna yakın).
   Yetmezse ağırlığı çıkarın, M5 somunu motor tarafındaki altıgen cebe koyun, M5 × 6 cıvatayı dış
   yüzden takıp sıkın (yaklaşık 49 g·mm). Cıvata somunu tutar; dönerken somun çıkmaz.
7. Yatağı tahtanın altına, köşeye yakın, 4 ahşap vidasıyla **sıkıca** vidalayın. Gevşek bağlantı
   titreşimi yutar.
8. Tahtanın ayaklarının altına yumuşak lastik takoz koyun; tahta daha çok sallanır.

Köşeler ve motorlar: kuzeybatı M1 (bölge 0), kuzeydoğu M2 (bölge 2), güneybatı M3 (bölge 6),
güneydoğu M4 (bölge 8).

## İlk deneme

- L293D motora yaklaşık 3–3,5 V verir. Ağırlık motoru çok yavaşlatırsa M5 cıvatayı çıkarın.
- Yazılım en fazla %80 güç ve en fazla 5 s çalıştırır; yumuşak başlangıç en az 150 ms.
- Dört motor birlikte çalışırken ESP32 yeniden başlıyorsa motor gücü için kondansatör
  (470–1000 µF) ve kalın toprak kablosu ekleyin.

## Baskıya gönderirken

Kendi yazıcınız varsa STL'leri dilimleyiciye (Cura, PrusaSlicer, Bambu Studio, OrcaSlicer)
açın; parçalar doğru duruşta gelir, döndürmeyin, destek kapalı. Yukarıdaki ayarlarla G-code
çıkarıp basın.

Laboratuvara ya da baskı servisine şunu iletin (tahmini filament: dört takım için yaklaşık
90–100 g PETG; yatak başına 1,5–2 saat, ağırlık başına 15 dakika civarı):

> 3 dosya: `fit_test.stl` 1 adet (önce bu), `motor_mount.stl` 4 adet, `eccentric_weight.stl` 4 adet.
> Malzeme PETG (yoksa PLA). Katman 0,2 mm. Destek yok, parçalar dosyadaki duruşta basılsın.
> `motor_mount`: 4 duvar, %30 dolgu. `eccentric_weight`: %100 dolgu. Ölçüler mm.

## Ölçü kontrolü (`check_fit.py`)

Parçalar STL dosyalarının kendisi üzerinde, Blender'da çakışma hacmi hesaplanarak denendi
(0 mm³ = çakışma yok):

| Kontrol | Sonuç |
|---|---|
| Motor 20,0 × 15,0 tünelde | 0 |
| Motor 20,4 × 15,3 (en büyük tolerans) tünelde | 0 |
| Dönen ağırlık (yarıçap 15) ve yatak | 0 |
| Dönen M5 cıvata başı ve yatak | 0 |
| Dönen ağırlık ve tahta | 0 |
| Ağırlık ve motor, ön çıkıntı 2,0 ve 3,2 mm | 0 |

Kontrolün kendisi de denendi: 21,2 × 16,0'lık bir motor ve 19 mm'lik bir ağırlık çakışma verdi.
Basılmış parçalarla gerçek motor üzerinde henüz denenmedi; önce `fit_test.stl`.
