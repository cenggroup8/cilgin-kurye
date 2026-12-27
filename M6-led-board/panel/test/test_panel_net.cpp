// Panel ağı: oyunda kapanır, sunucu gidince açılır, bağlı telefon varken kapanmaz.
#include <cstdio>

#include "panel_net.h"

using panelnet::CLOSE_MS;
using panelnet::Gate;
using panelnet::OPEN_MS;

int checks = 0, errors = 0;
void check(bool ok, const char* what) {
  checks++;
  if (!ok) errors++, std::printf("HATA: %s\n", what);
}

/** `ms` boyunca 65 ms'de bir çalışır; son cevabı verir. */
bool run(Gate& g, uint32_t& now, uint32_t ms, bool server, int guests) {
  bool open = false;
  for (const uint32_t end = now + ms; int32_t(end - now) > 0; now += 65) open = g.step(now, server, guests);
  return open;
}

void story(uint32_t now) {
  Gate g;
  check(run(g, now, 60000, false, 0), "sunucu yokken acik kalir");
  check(run(g, now, CLOSE_MS - 500, true, 0), "baglanir baglanmaz kapanmaz");
  check(!run(g, now, 1000, true, 0), "10 sn sonra kapanir");
  check(!run(g, now, 300000, true, 0), "oyun boyunca kapali kalir");
  check(!run(g, now, 3000, false, 0), "kisa kopmada acilmaz");
  check(!run(g, now, 300000, true, 0), "kisa kopmadan sonra kapali kalir");
  check(!run(g, now, OPEN_MS - 500, false, 0), "10 sn dolmadan acilmaz");
  check(run(g, now, 1000, false, 0), "sunucu 10 sn yoksa acilir");
  check(run(g, now, 60000, true, 1), "panele bagli telefon varken kapanmaz");
  check(run(g, now, CLOSE_MS - 500, true, 0), "telefon ayrilinca sure bastan sayilir");
  check(!run(g, now, 1000, true, 0), "telefon ayrildiktan 10 sn sonra kapanir");
}

int main() {
  story(0);
  story(0xFFFFFFFFu - 65000);  // millis() basa donerken
  std::printf("panel agi: %d denetim, %d hata\n", checks, errors);
  return errors ? 1 : 0;
}
