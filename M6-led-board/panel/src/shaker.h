// Titreşim motorları: tek PWM çıkışı, GPIO25. İki motor aynı çıkışa bağlı ve birlikte döner.
// Motorlar pine doğrudan değil, bir transistör ya da MOSFET üzerinden bağlanmalı (motor
// uçlarında ters bağlı diyot ile): ESP32 pini motorun akımını veremez.
//
// Panelde Gösterim sekmesi, "Motorlar" bölümü: aç / kapat anahtarı (açılışta kapalı), güç ve
// "Motoru test et". Anahtar açıkken her deprem motorları da çalıştırır.
#pragma once
#include <Arduino.h>

namespace shaker {

constexpr int kPin = 25;

void begin();
void setEnabled(bool on);  // kapatınca motorlar hemen durur (test de)
bool enabled();
void setPower(float p);    // en yüksek güç, 0,2-1
float power();

/** Anahtardan bağımsız: motorları `ms` boyunca en yüksek güçte çalıştırır. 0: testi durdur. */
void test(uint32_t now, uint32_t ms);

/**
 * Sunucunun titreşim komutu (board_protocol.md `V`): `duty` (0-1) güçle `ms` boyunca, `rampMs`
 * yumuşak başlama ve bitişle. Anahtar kapalıyken motorlar dönmez. Yeni komut eskisinin yerine geçer.
 */
void command(uint32_t now, float duty, uint32_t ms, uint32_t rampMs);
/** Sunucu komutunu hemen durdurur (sunucu bağlantısı koptu). */
void stopCommand();

/** Her karede çağrılır. Deprem sürerken `active` true. */
void update(uint32_t now, bool active, uint32_t age, uint32_t length, float mag);
bool running();
float duty();

}  // namespace shaker
