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

Ortam değişkenleri: `PORT` (varsayılan 8080), `PUBLIC_HOST` (QR'daki adres, varsayılan LAN adresi), `SEED`.

## Neler gerçek, neler yer tutucu

| Parça | Durum | Kim değiştirecek |
|---|---|---|
| M2 oturum, kontroller, girdi kuyruğu, yayın | gerçek | |
| M1 döngü, M1-2 maç ve lobi | gerçek | |
| M3 fizik ve trafik | `standStillM3`: motorlar durur, NPC yok | I3 #158, I4 #159 |
| M1-3 teslimat | yok | I6 #161 |
| M1-4 engeller ve deprem, M1-5 admin komutları | yok | I9 #164, I10 #165 |

Her modülün kendi sahte komşuları yerinde duruyor; modül testleri ve demoları onlarla çalışmaya devam ediyor.

## Test

```bash
npm test
```
