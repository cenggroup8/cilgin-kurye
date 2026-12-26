#pragma once
// Son renkler: ekibin çiziminden LED değerlerine (gamma, parlaklık, akım sınırı). Panelden
// bağımsızdır, bilgisayarda da denenir. Parlaklık burada uygulanır; çıkış başka çarpan kullanmaz.
//
// Üst üste depremlerden sonra engeller tek başına sınırın iki üç katını ister. Akım bu yüzden
// sırayla paylaşılır: önce oyuncular, noktalar ve "beni bul", sonra yol ve engeller, kalan deprem
// halkasına. Deprem sürdükçe halkanın payı ayrılmıştır; halka büyürken engeller oynamaz.

#include <algorithm>
#include <cmath>
#include <cstdint>

#include "team/led/board_renderer.h"
#include "team/led/post_process.h"

namespace boost {

constexpr float RING_SHARE = 0.6f;  // deprem sürerken akımın halkaya ayrılan bölümü
constexpr float MARGIN_MA = 60;     // yuvarlama payı: show() sınıra gelip bütün tahtayı kısmasın

/**
 * Sönük bir LED'in yuvarlamada sönen kanalı en az 1 yanar mı: 20'den büyükse ya da rengin güçlü bir
 * kanalıysa. Yoksa sönük sarının yeşili sönüyor, LED kırmızı görünüyordu.
 */
inline bool keepsOn(const uint8_t in[3], int k) {
  const uint8_t top = std::max({in[0], in[1], in[2]});
  return in[k] >= 20 || (top >= 20 && in[k] * 2 >= top);
}

/** `level`: engellerin kareden kareye taşınan parlaklığı; yeni engel çıkınca yumuşak değişir. 1 ile başlar. */
inline void finish(const led::BoardRenderer& r, const led::Frame& frame, float bright, uint32_t maxMa, float& level, uint8_t* rgb) {
  using Use = led::BoardRenderer::Use;
  float first = 0, scene = r.covered() * bright, ring = 0;
  uint32_t dim = 0;  // sönük zemin kanalları: en az 1 kalır, yol kaybolmaz
  for (uint16_t i = 0; i < led::kLedCount; i++) {
    const Use u = r.use(i);
    const uint8_t in[3] = {frame[i].r, frame[i].g, frame[i].b};
    for (int k = 0; k < 3; k++) {
      const float v = led::gamma8(in[k]) * (u == Use::Find || u == Use::Ring ? 1.0f : bright);
      if (u == Use::Ring) ring += v;
      else if (u != Use::Scene) first += v;
      else if (v < 2.0f) dim += keepsOn(in, k) ? 1 : 0;
      else scene += v;
    }
  }
  const float budget = std::fmax(0.0f, (float(maxMa) - led::kLedCount - MARGIN_MA) * 255.0f / 20.0f - first - dim);
  const float forScene = budget * (1.0f - RING_SHARE * r.quakeShare());
  const float target = scene > forScene ? forScene / scene : 1.0f;
  // Kare başına en çok %10 azalır, %3 artar. Azalırken bütçenin tamamını yine de aşamaz.
  level = target > level ? std::fmin(target, level * 1.03f + 0.001f) : std::fmax(target, level * 0.90f);
  if (scene * level > budget) level = budget / scene;
  const float kScene = level;
  const float left = std::fmax(0.0f, budget - scene * kScene);
  const float kRing = ring > left ? left / ring : 1.0f;
  for (uint16_t i = 0; i < led::kLedCount; i++) {
    const Use u = r.use(i);
    const uint8_t in[3] = {frame[i].r, frame[i].g, frame[i].b};
    const float m = u == Use::Find ? 1.0f : u == Use::Ring ? kRing : u == Use::Player ? bright : bright * kScene;
    for (int k = 0; k < 3; k++) {
      uint8_t out = uint8_t(led::gamma8(in[k]) * m);
      if (out == 0 && keepsOn(in, k)) out = 1;
      rgb[i * 3 + k] = out;
    }
  }
}

}  // namespace boost
