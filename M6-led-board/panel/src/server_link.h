// Sunucu modu (I10, #165): tahta oyun sunucusuna baglanir, oyunu LED'lere cizer, vuruslari
// deprem olayi olarak gonderir, sunucunun titresim komutuyla motorlari calistirir.
//
// Tahta kendi Wi-Fi agini (panel) acik tutar ve ayrica ayarlanan Wi-Fi agina baglanir (AP + STA).
// Sunucuyu o agda kendisi bulur (contracts/board_protocol.md bolum 7): UDP yayini, 5 sn sonra
// yedek adres. Baglanti kodu ekibin M6-1 kodunun kopyasidir (src/team/link, firmware/src/link).
//
// Wi-Fi adi, sifresi, yedek adres ve "acilista sunucu modu" flasta kalir.
#pragma once
#include <Arduino.h>

#include "hit_sensor.h"

namespace serverlink {

void begin(uint16_t localPort = 47101);

/** Sunucu modu acik mi (LED'ler sunucunun oyununu gosterir). */
bool on();
void setOn(bool on);

/** Wi-Fi agi; bos ad Wi-Fi'i kapatir. Hemen baglanmayi dener ve flasa yazar. */
void setWifi(const String& ssid, const String& pass);
/** Arama bir sey bulamazsa denenen sunucu adresi (IP); bos olabilir. */
void setBackupHost(const String& host);

/** Her turda: baglanti, titresim komutlari, durum raporu, sensor ornekleri. */
void poll(uint32_t now, uint16_t fps, uint32_t maEst);

/** Yeni vurus: sunucu modu aciksa deprem olayi olarak gider. Gittiyse true. */
bool sendHit(const hits::Hit& h);

/** Kare: LED sayisi x 3 bayt, harita sirasinda, gamma uygulanmis. */
void render(uint32_t now, uint8_t* rgb, float brightness, uint32_t maxMa);
/** Sunucunun ayarindaki parlaklik (0,1-1); ayar gelmediyse -1. */
float serverBrightness();

/** Panel icin: {"on":..,"wifi":..,"ip":..,"ssid":..,"yedek":..,"bag":..,"sunucu":..,"faz":..,"durum":..} */
int statusJson(char* out, size_t cap);

}  // namespace serverlink
