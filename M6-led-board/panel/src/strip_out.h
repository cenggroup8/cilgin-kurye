#pragma once
// LED çıkışı (WS2812, RMT). Adafruit kitaplığı kanala 64 bitlik bellek verir: işlemci 40 us
// gecikince (Wi-Fi gibi) eski bitler yeniden gider, renkler kayar ve tahta bir an parlar.
// Burada her zincirin belleği 4 kat büyüktür (160 us pay) ve kanallar bir kez kurulur.

#include <Arduino.h>

namespace strip {

constexpr uint32_t TICK_HZ = 10000000;  // 0,1 us
constexpr int BITS = 24;

constexpr uint16_t MAX_LEDS = 526;  // uzun zincir

/** Gönderilecek bitler. İki zincir sırayla kullanır: ikisine ayrı bellek (100 KB) Wi-Fi'a az yer bırakır. */
inline rmt_data_t* bits = nullptr;

/** Bir zincir. İki zincir RMT belleğinin tamamını kullanır (2 x 4 blok); başka RMT kullanılmaz. */
class Chain {
 public:
  Chain(uint8_t pin, uint16_t leds) : pin_(pin), leds_(leds < MAX_LEDS ? leds : MAX_LEDS) {}

  bool begin() {
    if (!bits) bits = static_cast<rmt_data_t*>(malloc(size_t(MAX_LEDS) * BITS * sizeof(rmt_data_t)));
    ok_ = bits && rmtInit(pin_, RMT_TX_MODE, RMT_MEM_NUM_BLOCKS_4, TICK_HZ);
    return ok_;
  }

  void set(uint16_t led, uint8_t r, uint8_t g, uint8_t b) {
    if (led < leds_) grb_[led] = uint32_t(g) << 16 | uint32_t(r) << 8 | b;
  }

  /** Gönderir ve bitmesini bekler (524 LED yaklaşık 16 ms). */
  void show() {
    if (!ok_) return;
    rmt_data_t* d = bits;
    for (uint16_t led = 0; led < leds_; led++) {
      for (int i = BITS - 1; i >= 0; i--, d++) {
        const bool one = grb_[led] >> i & 1;
        d->level0 = 1;
        d->duration0 = one ? 8 : 4;
        d->level1 = 0;
        d->duration1 = one ? 4 : 8;
      }
    }
    rmtWrite(pin_, bits, size_t(leds_) * BITS, 100);
  }

 private:
  uint8_t pin_;
  uint16_t leds_;
  uint32_t grb_[MAX_LEDS] = {};
  bool ok_ = false;
};

}  // namespace strip
