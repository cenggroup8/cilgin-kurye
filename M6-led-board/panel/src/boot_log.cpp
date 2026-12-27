#include "boot_log.h"

#include <Preferences.h>
#include <esp_system.h>

namespace bootlog {

namespace {

constexpr size_t KEEP = 8;
uint8_t last[KEEP] = {};
size_t kept = 0;
uint32_t count = 0;

const char* name(uint8_t reason) {
  switch (esp_reset_reason_t(reason)) {
    case ESP_RST_POWERON: return "guc";  // elektrik gidip geldi ya da EN düğmesi / USB
    case ESP_RST_BROWNOUT: return "voltaj";
    case ESP_RST_PANIC: return "cokme";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT: return "takilma";
    case ESP_RST_SW: return "yazilim";
    default: return "diger";
  }
}

}  // namespace

void begin() {
  Preferences prefs;
  if (prefs.begin("acilis", false)) {
    count = prefs.getUInt("n", 0);
    uint8_t old[KEEP];
    // Kayıt yokken okuma hata yazar: önce var mı bakılır.
    const size_t n = prefs.isKey("son") ? prefs.getBytes("son", old, KEEP) : 0;
    last[0] = uint8_t(esp_reset_reason());
    kept = 1;
    for (size_t i = 0; i < n && kept < KEEP; i++) last[kept++] = old[i];
    prefs.putUInt("n", ++count);
    prefs.putBytes("son", last, kept);
    prefs.end();
  }
  Serial.printf("acilis %s\n", json().c_str());
}

String json() {
  String out = "{\"sayi\":" + String(count) + ",\"son\":[";
  for (size_t i = 0; i < kept; i++) out += String(i ? "," : "") + "\"" + name(last[i]) + "\"";
  return out + "]}";
}

}  // namespace bootlog
