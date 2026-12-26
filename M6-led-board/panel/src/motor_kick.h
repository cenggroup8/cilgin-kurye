// Motorun kalkışı: duran motoru ileri-geri sarsıp yerinden koparır (yalnız hesap, pin yok).
//
// Motor sürücüsü (L293D) 5 V'un 1,5-2 V'unu yer. Kalan gerilim dönen motoru döndürür ama duranı
// her zaman kaldıramaz: motor öter, elle itince döner. Güç zaten en fazlası, artırılamaz. Bunun
// yerine yön birkaç kez değişir: dengesiz ağırlık salıncak gibi her seferinde biraz daha açılır.
// Ağırlığın salınım süresi bilinmiyor, bu yüzden vuruşlar kısadan uzuna gider.
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace shaker {

constexpr uint16_t ROCK_MS[] = {60, 60, 80, 80, 110, 110, 150, 150};  // geri, ileri, geri, ileri...
constexpr uint32_t GAP_MS = 10;    // yön değişirken motor boşta: sürücüye iki akım binmesin
constexpr uint32_t HOLD_MS = 400;  // sarsmadan sonra tam güçle ileri: hızını alsın

struct Drive {
  float level;   // 0-1
  bool reverse;
};

class Starter {
 public:
  /** `target`: istenen güç, `full`: kalkıştaki güç. Duran motor 0'dan büyük ilk istekte sarsılır. */
  Drive step(uint32_t now, float target, float full) {
    if (target <= 0) {
      running_ = false;
      return {0, false};
    }
    if (!running_) {
      running_ = true;
      starting_ = true;
      start_ = now;
    }
    if (!starting_) return {target, false};
    uint32_t t = now - start_;
    for (size_t i = 0; i < sizeof(ROCK_MS) / sizeof(ROCK_MS[0]); i++) {
      if (t < ROCK_MS[i]) return {i > 0 && t < GAP_MS ? 0 : full, i % 2 == 0};
      t -= ROCK_MS[i];
    }
    if (t < HOLD_MS) return {full, false};
    starting_ = false;  // uzun süre çalışınca saat başa dönerse yeniden sarsmasın
    return {target, false};
  }

 private:
  bool running_ = false, starting_ = false;
  uint32_t start_ = 0;
};

}  // namespace shaker
