#include "wifi_join.h"

#include <Preferences.h>
#include <WiFi.h>
#include <esp_wifi.h>

#include "wifi_list.h"

namespace wifi {

namespace {

constexpr uint32_t JOIN_MS = 12000;       // bu surede baglanmazsa siradaki ag
constexpr uint32_t LOST_MS = 8000;        // kopunca once kart kendisi yeniden dener
constexpr uint32_t NO_SERVER_MS = 30000;  // agda sunucu yok: diger hatirlanan aglara bak
constexpr uint32_t SCAN_MAX_MS = 15000;
constexpr uint32_t REST_MS = 3000;         // hicbir ag olmadi: yeni taramadan once
constexpr uint32_t REST_PANEL_MS = 20000;  // panel acikken daha seyrek: tarama paneli yavaslatir

enum class Step { Idle, Rest, Scan, Join, Up };

Preferences prefs;
KnownList known;
std::vector<Seen> seen;
std::vector<std::string> tried;  // bu turda denenen aglar

Step step = Step::Idle;
uint32_t since = 0;      // adimin basladigi an
uint32_t upSeen = 0;     // agin en son bagli goruldugu an
uint32_t serverAt = 0;   // sunucunun en son bagli goruldugu an (ya da aga baglanma ani)
Known target;            // denenen ya da bagli olunan ag
bool chosen = false;     // target panelden ya da seri porttan secildi
bool scanning = false;
bool looking = false;    // bagliyken baska ag aranan tarama
const char* trouble = "";
// Wi-Fi gorevinden yazilir.
volatile uint8_t lastReason = 0;
volatile bool badPassword = false;

void save() {
  prefs.putUChar("n", uint8_t(known.all().size()));
  int i = 0;
  for (const Known& k : known.all()) {
    prefs.putString(("s" + String(i)).c_str(), k.ssid.c_str());
    prefs.putString(("p" + String(i)).c_str(), k.pass.c_str());
    i++;
  }
  // Unutulan aglarin sifresi flasta kalmasin.
  for (; i < int(KnownList::MAX); i++) {
    prefs.remove(("s" + String(i)).c_str());
    prefs.remove(("p" + String(i)).c_str());
  }
}

void load() {
  prefs.begin("aglar", false);
  if (prefs.isKey("n")) {
    for (int i = 0; i < prefs.getUChar("n", 0); i++)
      known.append(prefs.getString(("s" + String(i)).c_str(), "").c_str(), prefs.getString(("p" + String(i)).c_str(), "").c_str());
    return;
  }
  // Onceki surum tek agi "sunucu" altinda tutuyordu: bir kez buraya tasinir.
  Preferences old;
  if (old.begin("sunucu", false)) {
    if (old.isKey("ssid")) known.append(old.getString("ssid", "").c_str(), old.getString("pass", "").c_str());
    save();
    if (prefs.isKey("n")) old.remove("ssid"), old.remove("pass");
    old.end();
  }
}

void go(Step s, uint32_t now) {
  step = s;
  since = now;
}

void startScan() {
  if (scanning) return;
  // Baglanmaya calisirken tarama yapilamaz; bagliyken yapilir, ag kopmaz.
  scanning = WiFi.scanNetworks(true) != WIFI_SCAN_FAILED;
}

void connectTo(const Known& k, bool byUser, uint32_t now) {
  target = k;
  chosen = byUser;
  lastReason = 0;
  badPassword = false;
  if (scanning) {
    esp_wifi_scan_stop();
    WiFi.scanDelete();
    scanning = false;
  }
  WiFi.disconnect(false, false);
  WiFi.begin(target.ssid.c_str(), target.pass.length() ? target.pass.c_str() : nullptr);  // beklemez
  Serial.printf("Wi-Fi: %s agina baglaniliyor\n", target.ssid.c_str());
  go(Step::Join, now);
}

void lookAround(uint32_t now) {
  WiFi.disconnect(false, false);
  looking = false;
  startScan();
  go(Step::Scan, now);
}

bool wrongPassword(uint8_t reason) {
  switch (reason) {
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_AUTH_FAIL:
    case WIFI_REASON_MIC_FAILURE:
      return true;
    default:
      return false;
  }
}

void joinFailed(uint32_t now) {
  if (chosen) {
    if (badPassword) {
      trouble = "sifre yanlis olabilir";
    } else {
      trouble = lastReason == WIFI_REASON_NO_AP_FOUND ? "ag bulunamadi" : "baglanilamadi";
      // Ag simdi burada degil (ya da mesgul) ama ayar dogru olabilir: hatirla, gorununce baglan.
      if (known.remember(target.ssid, target.pass)) save();
    }
  }
  Serial.printf("Wi-Fi: %s agina baglanilamadi (neden %u)\n", target.ssid.c_str(), unsigned(lastReason));
  tried.push_back(target.ssid);
  if (known.all().empty()) {
    WiFi.disconnect(false, false);
    target = Known{};
    go(Step::Idle, now);
  } else {
    lookAround(now);
  }
}

/** Biten taramayi alir. Tarama bittiyse (ya da olmadiysa) true. */
bool takeScan(uint32_t now) {
  if (!scanning) return true;
  const int n = WiFi.scanComplete();
  if (n == WIFI_SCAN_RUNNING) return false;
  scanning = false;
  if (n >= 0) {
    std::vector<Seen> found;
    for (int i = 0; i < n; i++)
      found.push_back(Seen{WiFi.SSID(i).c_str(), int(WiFi.RSSI(i)), WiFi.encryptionType(i) != WIFI_AUTH_OPEN});
    seen = tidy(std::move(found));
  }
  WiFi.scanDelete();
  return true;
}

}  // namespace

void begin() {
  load();
  WiFi.mode(WIFI_AP_STA);  // panel agi acik kalir
  WiFi.setAutoReconnect(true);
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) {
    const uint8_t reason = info.wifi_sta_disconnected.reason;
    if (reason == WIFI_REASON_ASSOC_LEAVE) return;  // kendi istegimizle ayrilma
    lastReason = reason;
    if (wrongPassword(reason)) badPassword = true;
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  if (known.all().empty()) startScan();  // panel acilinca liste hazir olsun
  else connectTo(known.all()[0], false, millis());
}

void join(const String& ssid, const String& pass) {
  if (ssid.length() == 0) return;
  Known k{matchTyped(ssid.c_str(), seen), pass.c_str()};
  if (const Known* old = known.find(k.ssid); old && k.pass.empty()) k.pass = old->pass;
  trouble = "";
  tried.clear();
  connectTo(k, true, millis());
}

void forget(const String& ssid) {
  const std::string s = ssid.c_str();
  if (known.forget(s)) save();
  if (known.all().empty() && (step == Step::Scan || step == Step::Rest)) go(Step::Idle, millis());
  if (target.ssid != s) return;
  WiFi.disconnect(false, false);
  target = Known{};
  trouble = "";
  go(known.all().empty() ? Step::Idle : Step::Rest, millis());
}

void scan() {
  if (step != Step::Join) startScan();
}

void poll(uint32_t now, bool needServer, bool serverFound) {
  const bool up = WiFi.status() == WL_CONNECTED;
  const bool panelOpen = WiFi.softAPgetStationNum() > 0;
  const bool scanDone = takeScan(now);
  switch (step) {
    case Step::Idle:
      return;
    case Step::Rest:
      if (now - since >= (panelOpen ? REST_PANEL_MS : REST_MS)) lookAround(now);
      return;
    case Step::Scan: {
      if (!scanDone && now - since < SCAN_MAX_MS) return;
      if (const Known* k = known.next(seen, tried)) return connectTo(Known(*k), false, now);
      // Gorunen aglarin hepsi denendi. Son kullanilan ag gizli olabilir: gorunmese de dene.
      const Known& last = known.all()[0];
      const bool blind = std::find(tried.begin(), tried.end(), last.ssid) == tried.end();
      if (blind) return connectTo(Known(last), false, now);
      tried.clear();
      return go(Step::Rest, now);
    }
    case Step::Join:
      if (up) {
        if (known.remember(target.ssid, target.pass)) save();
        trouble = "";
        Serial.printf("Wi-Fi: %s agina baglandi, adres %s\n", target.ssid.c_str(), WiFi.localIP().toString().c_str());
        upSeen = serverAt = now;
        looking = false;
        return go(Step::Up, now);
      }
      if (now - since >= JOIN_MS) joinFailed(now);
      return;
    case Step::Up:
      if (up) upSeen = now;
      if (serverFound || !needServer) serverAt = now;
      if (serverFound) tried.clear();
      if (!up && now - upSeen >= LOST_MS) {
        tried.clear();
        return lookAround(now);
      }
      if (looking && scanDone) {
        looking = false;
        serverAt = now;
        tried.push_back(target.ssid);
        if (const Known* k = known.next(seen, tried)) return connectTo(Known(*k), false, now);
        tried.clear();  // baska ag yok: burada kal
      }
      // Panel acikken ag degistirme: kanal degisirse telefonun panel baglantisi kopar.
      if (!looking && !panelOpen && known.all().size() > 1 && now - serverAt >= NO_SERVER_MS) {
        looking = true;
        startScan();
      }
      return;
  }
}

bool connected() { return step == Step::Up && WiFi.status() == WL_CONNECTED; }

String current() { return String(target.ssid.c_str()); }

const char* stateName() {
  if (connected()) return "bagli";
  if (step == Step::Idle) return "ayarlanmadi";
  return step == Step::Scan || step == Step::Rest ? "araniyor" : "baglaniyor";
}

const char* problem() { return trouble; }

String networksJson() {
  std::string out = std::string("{\"tarama\":") + (scanning ? "1" : "0") + ",\"aglar\":[";
  bool first = true;
  const auto add = [&](const std::string& ssid, int rssi, bool locked, bool saved) {
    out += std::string(first ? "" : ",") + "{\"ad\":\"" + jsonText(ssid) + "\",\"rssi\":" + std::to_string(rssi) +
           ",\"kilit\":" + (locked ? "1" : "0") + ",\"kayitli\":" + (saved ? "1" : "0") + "}";
    first = false;
  };
  for (const Seen& s : seen) add(s.ssid, s.rssi, s.locked, known.find(s.ssid) != nullptr);
  for (const Known& k : known.all())
    if (std::none_of(seen.begin(), seen.end(), [&](const Seen& s) { return s.ssid == k.ssid; }))
      add(k.ssid, 0, !k.pass.empty(), true);
  return String((out + "]}").c_str());
}

}  // namespace wifi
