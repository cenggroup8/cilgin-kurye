# Oyun sunucusu

M1 (oyun kuralları) ve M2 (ağ) tek süreçte. Telefonlar QR ile katılır, admin `/admin` adresini açar.

```
telefon ──► M2-1 oturum ──► M2-2 kontroller ──► M2-2 girdi kuyruğu ──► M1 tick
telefon ◄── M2-1 joined / bad_join ◄──────────── M1-2 katılma cevapları ◄┘
        ◄── M2-3 yayın ◄──────────────────────── M1 oyun durumu
```

## Çalıştırma

```bash
npm run setup        # bu klasör, M1 ve M2 için npm ci
npm --prefix ../M4-player-client ci && npm --prefix ../M4-player-client run build
npm --prefix ../M5-admin-panel ci && npm --prefix ../M5-admin-panel run build
npm start
```

Ortam değişkenleri: `PORT` (varsayılan 8080), `PUBLIC_HOST` (QR'daki adres, varsayılan LAN adresi), `SEED`, `ADMIN_PIN` (panel PIN'i; verilmezse her açılışta yeni bir PIN üretilir).

Panel PIN ister. Terminaldeki `admin` bağlantısında PIN hazırdır; adresi elle açarsan panel PIN'i bir kez sorar. Sunucu yeniden açılınca PIN değişir; demo boyunca aynı kalsın istersen `ADMIN_PIN=... npm start` kullan.

## Oyun kaydı

Sunucu her açılışta `M1-game-server/logs/game-<zaman>-seed<seed>.ndjson` dosyasına seed'i ve her tick'in girdisini (kontroller, katılmalar, admin komutları, tahta olayları) yazar. Kayıt `replayGame` (`src/replay.ts`) ile ağsız bir sunucuda aynı oyunu yeniden oynatır. Döngü geride kalırsa tick atlamaz, biriken tick'leri sırayla işler ve olay günlüğüne not düşer. Panelin olay günlüğü (`event`, `log_get`) katılma, kopma, aşama, admin komutu ve tahta olaylarını Türkçe satırlarla gösterir.

## Neler gerçek, neler yer tutucu

| Parça | Durum | Kim değiştirecek |
|---|---|---|
| M2 oturum, kontroller, girdi kuyruğu, yayın | gerçek | |
| M1 döngü (tick başına bir kontrol), M1-2 maç ve lobi, oyun kaydı ve olay günlüğü | gerçek | |
| M3 fizik ve trafik: motorlar, çarpışma ve düşme, NPC arabalar, botlar, rotalar ve seyahat süreleri (`src/m3-adapter.ts`) | gerçek. M3 parametreleri her tick M1 kayıt defterinden okunur | Telefondaki tahmin: I4 #159 |
| Ağ emülatörü (M2-4): telefon bağlantılarında gecikme, jitter, kayıp | gerçek. Panelin Ağ sayfasından ya da `net.<p>.<up\|down>.*` parametreleriyle | |
| M1-3 teslimat: paket, teslim noktası, pusula, "Find me", takım puanları, panelde teslimat süresi ve mesafesi | gerçek | I3 #158: M3'ün seyahat süresi tablosu (o gelene kadar mesafeden tahmin, 8 m/s) |
| M1-4 engeller ve deprem, M1-5 admin komutları | gerçek | |
| Fiziksel tahta | Bağlı değil. M1 panelden gelen depremi doğrudan başlatır. | I10 #165 |
| Panel grafikleri | M1 skor, hız, düşme ve trafik verilerini gönderir. M2-3 her telefonun ping, jitter ve kare hızını saniyede iki kez ölçüp M1’e verir; M1 bunları kendi metrikleriyle birlikte panele gönderir. | |

Her modülün kendi sahte komşuları yerinde duruyor; modül testleri ve demoları onlarla çalışmaya devam ediyor.

## Panelden deneme

1. Telefonda QR kodunu açıp bir takım seç. Bilgisayarda terminaldeki `admin` bağlantısını aç.
2. **Başlat** düğmesine bas. Geri sayım bitince **Tüm tahta** seçiliyken **Deprem başlat** düğmesine bas. Haritada deprem bölgesi görünür ve telefondaki kamera sallanır.
3. Haritadan bir engel ekle. Paneli yenilediğinde engel, son ölçümler ve kabul edilen komutların grafikteki işaretleri geri gelir.

M5, `/ws/admin` üzerinden bağlanır. M2 komutları sıraya koyar. M1-5 her komutu bir sonraki tick içinde işler ve yanıtı komutu gönderen sekmeye iletir. Parametreler aynı oturumda maç sıfırlanınca korunur. Henüz bağlanmamış modüllerin parametreleri ve toplu parametre sıfırlama işlemi `owner_not_connected` döndürür.

## Test

```bash
npm test
```
