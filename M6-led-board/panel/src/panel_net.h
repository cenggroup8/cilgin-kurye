// Panelin kendi Wi-Fi ağı ne zaman açık olsun (yalnız karar; donanım yok, bilgisayarda test edilir).
//
// İkinci ağ ESP32'ye saniyede ~10 fazladan yayın yaptırır; besleme sınırdaysa her yayın voltajı
// düşürür. Oyun sırasında gerekmez: panel, oyun ağından tahtanın adresiyle de açılır.
#pragma once
#include <stdint.h>

namespace panelnet {

constexpr uint32_t CLOSE_MS = 10000;  // sunucuya bu kadar kesintisiz bağlıyken kapanır
constexpr uint32_t OPEN_MS = 10000;   // sunucu bu kadar yokken yeniden açılır

class Gate {
 public:
  /** Her turda. `guests`: panel ağına bağlı cihaz; varken ağ kapanmaz. Ağ açık olmalıysa true. */
  bool step(uint32_t now, bool serverFound, int guests) {
    const bool wantOpen = !serverFound || (open_ && guests > 0);
    if (wantOpen == open_) {
      since_ = now;
    } else if (now - since_ >= (open_ ? CLOSE_MS : OPEN_MS)) {
      open_ = wantOpen;
      since_ = now;
    }
    return open_;
  }

 private:
  bool open_ = true;  // açılışta ağ kuruludur
  uint32_t since_ = 0;
};

}  // namespace panelnet
