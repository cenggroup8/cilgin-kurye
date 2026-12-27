# Oyun sunucusu

M1 (oyun kuralları) ve M2 (ağ) tek süreçte. Telefonlar QR ile katılır, admin `/admin` adresini açar.

```
telefon ──► M2-1 oturum ──► M2-2 kontroller ──► M2-2 girdi kuyruğu ──► M1 tick
telefon ◄── M2-1 joined / bad_join ◄──────────── M1-2 katılma cevapları ◄┘
        ◄── M2-3 yayın ◄──────────────────────── M1 oyun durumu
LED tahta ──Q vuruş──► M2-4 BoardLink ──► M2-2 girdi kuyruğu ──► M1-4 deprem
LED tahta ◄──V titreşim, S tahta durumu, C ayar ◄──────────────── M1
```

## Çalıştırma

```bash
npm run setup        # bu klasör, M1 ve M2 için npm ci
npm --prefix ../M4-player-client ci && npm --prefix ../M4-player-client run build
npm --prefix ../M5-admin-panel ci && npm --prefix ../M5-admin-panel run build
npm start
```

Ortam değişkenleri: `PORT` (varsayılan 8080), `PUBLIC_HOST` (QR'daki adres, varsayılan LAN adresi), `SEED`,
`BOARD_PORT` (LED tahta bağlantısı, TCP ve UDP, varsayılan 47100; `off` ile kapalı).
Ortam değişkenleri: `PORT` (varsayılan 8080), `PUBLIC_HOST` (QR'daki adres, varsayılan LAN adresi), `SEED`.

Panel şifre ya da PIN istemez: bu bilgisayarda `http://localhost:8080/admin/`, başka cihazda terminaldeki ağ adresli `admin` bağlantısı. Sunucunun ağındaki herkes paneli açabilir; sunucuyu yalnız güvendiğiniz bir ağda çalıştırın.

Bilgisayar başka bir ağa geçince sunucuyu yeniden başlatmak gerekmez: paneldeki QR kodu ve altındaki adres birkaç saniyede yeni IP'ye döner, terminal yeni adresleri yazar. Yanlış ağ kartı seçilirse adresi `PUBLIC_HOST` ile ver.

## Oyun kaydı

Sunucu her açılışta `M1-game-server/logs/game-<zaman>-seed<seed>.ndjson` dosyasına seed'i ve her tick'in girdisini (kontroller, katılmalar, admin komutları, tahta olayları, tahtanın bağlı olup olmadığı) yazar. Kayıt `replayGame` (`src/replay.ts`) ile ağsız bir sunucuda aynı oyunu yeniden oynatır. Döngü geride kalırsa tick atlamaz, biriken tick'leri sırayla işler ve olay günlüğüne not düşer. Kayıt yazılamazsa (disk dolu, izin yok) oyun kayıtsız sürer, olay günlüğüne bir satır yazılır. Panelin olay günlüğü (`event`, `log_get`) katılma, kopma, aşama, admin komutu ve tahta olaylarını Türkçe satırlarla gösterir.

## Neler gerçek, neler yer tutucu

| Parça | Durum | Kim değiştirecek |
|---|---|---|
| M2 oturum, kontroller, girdi kuyruğu, yayın | gerçek | |
| M1 döngü (tick başına bir kontrol), M1-2 maç ve lobi, oyun kaydı ve olay günlüğü | gerçek | |
| M3 fizik ve trafik: motorlar, çarpışma ve düşme, NPC arabalar, botlar, rotalar ve seyahat süreleri (`src/m3-adapter.ts`) | gerçek. M3 parametreleri her tick M1 kayıt defterinden okunur | Telefondaki tahmin: I4 #159 |
| Ağ emülatörü (M2-4): telefon bağlantılarında gecikme, jitter, kayıp | gerçek. Panelin Ağ sayfasından ya da `net.<p>.<up\|down>.*` parametreleriyle | |
| M1-3 teslimat: paket, teslim noktası, pusula, "Find me", takım puanları, panelde teslimat süresi ve mesafesi | gerçek | I3 #158: M3'ün seyahat süresi tablosu (o gelene kadar mesafeden tahmin, 8 m/s) |
| M1-4 engeller ve deprem, M1-5 admin komutları | gerçek | |
| LED tahta bağlantısı (`src/board.ts`) | gerçek: tahta sunucuyu kendisi bulur, durum ve ayar alır, vuruşu deprem olarak gönderir | |
| Panel grafikleri | M1 skor, hız, düşme ve trafik verilerini gönderir. M2-3 her telefonun ping, jitter ve kare hızını saniyede iki kez ölçüp M1’e verir; M1 bunları kendi metrikleriyle birlikte panele gönderir. | |

Her modülün kendi sahte komşuları yerinde duruyor; modül testleri ve demoları onlarla çalışmaya devam ediyor.

## Panelden deneme

1. Telefonda QR kodunu açıp bir takım seç. Bilgisayarda terminaldeki `admin` bağlantısını aç.
2. **Başlat** düğmesine bas. Geri sayım bitince **Tüm tahta** seçiliyken **Deprem başlat** düğmesine bas. Haritada deprem bölgesi görünür ve telefondaki kamera sallanır.
3. Haritadan bir engel ekle. Paneli yenilediğinde engel, son ölçümler ve kabul edilen komutların grafikteki işaretleri geri gelir.

M5, `/ws/admin` üzerinden bağlanır. M2 komutları sıraya koyar. M1-5 her komutu bir sonraki tick içinde işler ve yanıtı komutu gönderen sekmeye iletir. Parametreler aynı oturumda maç sıfırlanınca korunur. Henüz bağlanmamış modüllerin parametrelerini değiştirmek `owner_not_connected` döndürür; "Başlangıç değerlerine dön" (`param_reset`) ise onlar bağlı olmasa da çalışır.

## LED tahta

Tahta aynı ağda açılınca UDP yayınıyla sunucuyu bulur (`contracts/board_protocol.md` bölüm 7);
bulunca paneldeki tahta bilgisi "bağlı" olur ve gecikme, kayıp ve sismik grafik gelir.

- **Tahtaya vuruş:** tahta `Q` gönderir, deprem bir sonraki tick'te başlar (kaynak "hand").
- **Panelden deprem:** önce tahtaya titreşim komutu gider; motorların olayı depremi başlatır. Tahta
  1,5 sn içinde olay göndermezse deprem oyunda yine başlar (K11). Tahta bağlı değilse hemen başlar.
- **Tahta sensörü** (`board.hit_sensor`, paneldeki düğme) başlangıçta açık. Kapatınca tahtaya vuruşlar yok sayılır, motorların
  olayı yine sayılır.
- **Parlaklık ve güç sınırı** (`board.brightness`, `board.max_ma`) yeni ayar olarak tahtaya gider.
  `board.state_hz` tahtaya saniyede kaç durum gönderildiğini hemen değiştirir.

## Test

```bash
npm test
npm run smoke        # uçtan uca: sunucu + 2 telefon + admin + tahta emülatörü, ~7 sn
npm run smoke -- -v  # tahtaya giden durumları da yazar
```

`smoke` gerçek sunucuyu tek süreçte açar; telefonlar ve admin gerçek WebSocket, tahta M6-5'in
emülatörü (`tools/emulators`) gerçek TCP/UDP ile bağlanır. Katılma, lobi, başlat, engel, tahtaya
vuruş, admin depremi, duraklatma, kopup dönme, parlaklık, bitiş ve sıfırlama adım adım denenir;
her adım ✓ ya da ✗ yazar, biri başarısız olursa çıkış kodu 1'dir. Donanım gerekmez. Bir PR
birleşince ya da birleştirmeden önce çalıştırın.
