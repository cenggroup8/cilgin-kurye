# Sanal tahta

Panelin sunucu modunu bilgisayarda çalıştırır ve LED tahtayı tarayıcıda gösterir. Tahta yokken
denemek ve final demoda B planı içindir (#28).

Kartta çalışan kodun aynısıdır: bağlantı (`../src/team/link`), ekibin çizim kodu
(`../src/team/led`) ve kesilmemiş tahtanın LED haritası (1050 LED, gerçek yerlerinde). Yalnız ağ
(bilgisayarın soketleri) ve LED çıkışı (tarayıcı) farklıdır. Sunucuyu kart gibi bulur: UDP yayını,
5 sn sonra yedek adres.

## Çalıştırma

macOS ya da Linux, Node.js 20+, `make` ve bir C++ derleyicisi (macOS: Xcode komut satırı araçları).

```bash
cd server && npm start                      # terminal 1: oyun sunucusu (LED tahta portu 47100)
cd M6-led-board/panel/sim
node virtual_board.mjs                      # terminal 2: derler ve başlatır
```

Tarayıcıda `http://localhost:8090`. Aynı ağdaki başka bir cihazdan (projektördeki bilgisayar)
bu bilgisayarın adresiyle açılır.

- Tahtaya tıklamak, o noktaya üstteki güçte bir vuruştur: sunucuya deprem olayı gider.
- Admin panelinden deprem verilince sunucu titreşim komutu gönderir: resim titrer ve sanal tahta
  hemen "motor" olayını bildirir (kart gibi).
- Üstte sunucu bağlantısı ve oyun aşaması yazar. Sunucu kapanınca "aranıyor" görünümüne geçer.

Seçenekler: `--http 8090` (sayfa portu), `--host 127.0.0.1` (yedek sunucu adresi; sunucu başka
bilgisayardaysa onun IP'si), `--port 47100` (sunucunun tahta portu).

Sunucu tek tahta tutar: yeni bağlanan eskisini düşürür, düşen de hemen yeniden bağlanır. Gerçek
kart ile sanal tahta aynı anda açıksa birbirini sürekli atarlar; demoda yalnız biri açık olsun.

Windows: `net_socket.h` Windows soketlerini de bilir, ama `Makefile` ve stdin okuma yalnız
macOS/Linux için denendi.
