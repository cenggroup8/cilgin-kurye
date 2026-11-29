// The two LED strips on the ESP32 (M6-3), sent with FastLED (the library chosen in #64).
// Chain A is on GPIO16 and chain B on GPIO17; FastLED drives each pin with its own RMT
// channel, so both chains are sent at the same time. Only for the board build.
//
// The colours that come in are final (post_process.h did gamma, brightness and the power
// limit), so FastLED must not change them: full brightness, no dithering, no correction.
#pragma once
#ifdef ARDUINO
#include <FastLED.h>

#include "strip_output.h"

namespace led {

class FastLedOutput : public StripOutput {
 public:
  /** FastLED does not report a pin that failed, so this is always true. */
  bool begin() override {
    FastLED.addLeds<WS2812B, kPinChainA, GRB>(a_, mapdata::kChainLeds[0]);
    FastLED.addLeds<WS2812B, kPinChainB, GRB>(b_, mapdata::kChainLeds[1]);
    FastLED.setBrightness(255);
    FastLED.setDither(DISABLE_DITHER);
    FastLED.clear(true);  // the strips may keep the colours of before the restart
    return true;
  }

  void show(const Rgb* const* chains, const uint16_t* counts, uint8_t chainCount) override {
    CRGB* const buffers[] = {a_, b_};
    for (uint8_t c = 0; c < chainCount && c < mapdata::kChainCount; c++) {
      for (uint16_t i = 0; i < counts[c] && i < mapdata::kChainLeds[c]; i++) {
        buffers[c][i] = CRGB(chains[c][i].r, chains[c][i].g, chains[c][i].b);
      }
    }
    FastLED.show();
  }

 private:
  static_assert(mapdata::kChainCount == 2, "one buffer and one pin for each chain");
  CRGB a_[mapdata::kChainLeds[0]];
  CRGB b_[mapdata::kChainLeds[1]];
};

}  // namespace led
#endif
