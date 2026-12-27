// Tahtanin oyun agina baglanmasi (AP + STA; panelin kendi agi oyun sirasinda kapanir, panel_net.h).
//
// Baglanilan her ag flasta kalir (en cok 8). Acilista son ag denenir; olmazsa etraf taranir ve
// gorunen, hatirlanan aglar sirayla denenir. Baglanti koparsa ayni sey yeniden yapilir. Sunucu modu
// acikken bagli agda 30 sn sunucu bulunmazsa gorunen diger hatirlanan aga gecilir.
#pragma once
#include <Arduino.h>

namespace wifi {

void begin();

/** Sectigin aga hemen baglan. Bos sifre: hatirlanan agsa kayitli sifresi, degilse sifresiz ag. */
void join(const String& ssid, const String& pass);
void forget(const String& ssid);
/** Etrafi tara (beklemez); sonuc `networksJson` icinde. */
void scan();

/** Her turda. `needServer`: sunucu modu acik; `serverFound`: sunucuya bagli. */
void poll(uint32_t now, bool needServer, bool serverFound);

bool connected();
/** Bagli olunan ya da denenen ag; yoksa bos. */
String current();
/** "ayarlanmadi", "araniyor", "baglaniyor" ya da "bagli". */
const char* stateName();
/** Son sectigin aga neden baglanilamadi; sorun yoksa bos. */
const char* problem();
/** {"tarama":0|1,"aglar":[{"ad":..,"rssi":..,"kilit":..,"kayitli":..}]}; rssi 0: su an gorunmuyor. */
String networksJson();

}  // namespace wifi
