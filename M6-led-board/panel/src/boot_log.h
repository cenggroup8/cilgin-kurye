// Kartın her açılışının nedeni flaşta kalır: tahta donarsa ya da koparsa neden olduğu sonradan okunur
// (`/durum` içinde "acilis", seri portta `durum`). Çökmede ayrıntı flaştaki coredump bölümündedir.
#pragma once
#include <Arduino.h>

namespace bootlog {

/** Bu açılışı kaydeder ve seri porta yazar. */
void begin();
/** {"sayi":12,"son":["guc","voltaj"]}; en yenisi başta, en çok 8. */
String json();

}  // namespace bootlog
