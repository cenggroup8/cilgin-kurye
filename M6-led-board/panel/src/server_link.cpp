#include "server_link.h"

#include <Preferences.h>
#include <WiFi.h>

#include <cmath>

#include "shaker.h"
#include "team/led/board_renderer.h"
#include "team/led/post_process.h"
#include "team/link/link.h"
#include "team/link/net_arduino.h"

namespace serverlink {

namespace {

constexpr const char* kFw = "panel-0.1.0";
constexpr uint32_t STATUS_MS = 1000;
constexpr uint32_t SENSOR_MS = 100;  // 10 ornek grubu / sn (board_protocol.md bolum 9)

Preferences prefs;
String ssid, pass, backup;
bool active = false;

boardlink::ArduinoNet* net = nullptr;
boardlink::Link* link = nullptr;

uint32_t lastStatus = 0, lastSensor = 0, eventId = 0;
uint32_t usedVersion = 0;

led::BoardRenderer& renderer() {
  static led::BoardRenderer r(led::RoadGraph::board());
  return r;
}

void makeLink() {
  boardlink::LinkSettings s;
  s.backupHost = backup.c_str();
  s.fw = kFw;
  s.board = "tahta-paneli";
  delete link;
  link = new boardlink::Link(*net, s);
  usedVersion = 0;
}

void startWifi() {
  if (ssid.length() == 0) {
    WiFi.disconnect(false, false);
    WiFi.mode(WIFI_AP);
    return;
  }
  WiFi.mode(WIFI_AP_STA);  // panel agi acik kalir
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid.c_str(), pass.c_str());  // beklemez
  Serial.printf("Wi-Fi: %s agina baglaniliyor\n", ssid.c_str());
}

/** `V` maskesinden bolge: tek motor kendi kosesi, digerleri orta (M1-4 MOTOR_BIT_OF_ZONE). */
uint8_t zoneOfMask(uint8_t mask) {
  switch (mask) {
    case 1: return 0;
    case 2: return 2;
    case 4: return 6;
    case 8: return 8;
    default: return 4;
  }
}

void sendMotorEvent(const boardlink::VibrateCmd& cmd) {
  boardlink::QuakeOut q;
  q.id = ++eventId;
  q.motor = true;
  q.mag = constrain(cmd.duty * 10.0f, 0.0f, 10.0f);
  q.zone = zoneOfMask(cmd.mask);
  q.u = (q.zone % 3 + 0.5f) / 3.0f;
  q.v = (q.zone / 3 + 0.5f) / 3.0f;
  q.conf = 1.0f;
  link->sendQuake(q);
}

}  // namespace

void begin(uint16_t localPort) {
  prefs.begin("sunucu", false);
  ssid = prefs.getString("ssid", "");
  pass = prefs.getString("pass", "");
  backup = prefs.getString("host", "");
  active = prefs.getBool("on", false);
  net = new boardlink::ArduinoNet(localPort);
  makeLink();
  startWifi();
  Serial.printf("sunucu modu %s (Wi-Fi: %s, yedek adres: %s)\n", active ? "acik" : "kapali",
                ssid.length() ? ssid.c_str() : "ayarlanmadi", backup.length() ? backup.c_str() : "yok");
}

bool on() { return active; }

void setOn(bool v) {
  if (v == active) return;
  active = v;
  prefs.putBool("on", v);
  if (!v) shaker::stopCommand();
  usedVersion = 0;
}

void setWifi(const String& s, const String& p) {
  ssid = s;
  pass = p;
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  startWifi();
}

void setBackupHost(const String& host) {
  backup = host;
  backup.trim();  // seri port: `sunucu yedek <ip>` başta boşluk bırakıyor
  prefs.putString("host", backup);
  makeLink();
}

void poll(uint32_t now, uint16_t fps, uint32_t maEst) {
  if (!active) return;
  link->poll(now);
  const bool connected = link->linkState() == boardlink::LinkState::Connected;

  // Baglanti koptuysa motorlar hemen durur (board_protocol.md bolum 8).
  if (!connected) shaker::stopCommand();
  boardlink::VibrateCmd cmd;
  while (link->takeVibrate(cmd)) {
    if (cmd.duty <= 0 || cmd.ms == 0) {  // dur: oyun duraklatildi ya da bitti, olay gonderilmez
      Serial.println("sunucudan motor: dur");
      shaker::stopCommand();
      hits::mute(now + 1000);  // motorlar dururken titresim vurus sayilmasin
      continue;
    }
    Serial.printf("sunucudan motor: guc %%%d, %u ms, anahtar %s\n", int(cmd.duty * 100 + 0.5f), cmd.ms,
                  shaker::enabled() ? "acik" : "kapali");
    shaker::command(now, cmd.duty, cmd.ms, cmd.rampMs);
    hits::mute(now + cmd.ms + 1000);  // titresim kendi kendine vurus sayilmasin
    // Motorlar tahtayi salladi: olay depremi baslatir (M1-4 bekliyor, K11).
    sendMotorEvent(cmd);
  }
  if (!connected) return;

  // Sensorler bir kez okunur: okuma tepe degerini sifirlar.
  static hits::SensorView sv[hits::kSensors];
  if (now - lastSensor >= SENSOR_MS) {
    lastSensor = now;
    float hz;
    hits::sensors(sv, hz);
    float level = 0;
    for (const auto& v : sv)
      if (v.ok) level = fmaxf(level, v.level);
    link->sendSensor(uint16_t(1000 / SENSOR_MS), &level, 1);
  }
  if (now - lastStatus >= STATUS_MS) {
    lastStatus = now;
    boardlink::StatusOut st;
    st.fw = kFw;
    st.fps = fps;
    st.rssi = int16_t(WiFi.RSSI());
    st.maEst = uint16_t(min<uint32_t>(maEst, 65535));
    st.heap = ESP.getFreeHeap();
    for (const auto& v : sv)
      if (!v.ok) st.err.push_back(v.addr == 0x68 ? "imu_68" : "imu_69");
    link->sendStatus(st);
  }
}

bool sendHit(const hits::Hit& h) {
  if (!active || link->linkState() != boardlink::LinkState::Connected) return false;
  boardlink::QuakeOut q;
  q.id = ++eventId;
  q.motor = false;
  q.peakG = fmaxf(h.peak[0], h.peak[1]);
  q.mag = constrain(h.strength, 0.0f, 10.0f);
  q.u = h.u;
  q.v = h.v;
  q.zone = uint8_t(constrain(h.zone, 0, 8));
  q.conf = h.confidence;
  link->sendQuake(q);
  return true;
}

void render(uint32_t now, uint8_t* rgb, float brightness, uint32_t maxMa) {
  static led::Frame frame;
  if (link->stateVersion() != usedVersion) {
    usedVersion = link->stateVersion();
    renderer().onState(link->latestState(), now);
    renderer().setWinners(link->latestState().winners);
  }
  renderer().draw(frame, now, link->config(), link->linkState());
  // Dusuk parlaklikta sonuk yol zemini yuvarlanip kaybolmasin (oyun modu ile ayni).
  // "Beni bul" ve deprem halkasi tam parlaklikta; o sirada serverBrightness() 1 dondugu icin
  // digerleri ayarli parlakliga burada indirilir.
  const bool boosted = renderer().boosted();
  if (boosted && link->hasConfig()) brightness = link->config().bright;
  const uint8_t floorValue = uint8_t(std::ceil(1.05f / brightness));
  for (uint16_t i = 0; i < led::kLedCount; i++) {
    const uint8_t in[3] = {frame[i].r, frame[i].g, frame[i].b};
    for (int k = 0; k < 3; k++) {
      uint8_t out = led::gamma8(in[k]);
      if (in[k] >= 20 && out < floorValue) out = floorValue;
      if (boosted && !renderer().highlighted(i)) out = uint8_t(out * brightness);
      rgb[i * 3 + k] = out;
    }
  }
  if (!boosted) return;
  // Akim sinirini asarsa yalniz parlak LED'ler kisilir; yoksa show() butun tahtayi kisardi.
  uint32_t normal = 0, bright = 0;
  for (uint16_t i = 0; i < led::kLedCount; i++) {
    const uint32_t sum = rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2];
    (renderer().highlighted(i) ? bright : normal) += sum;
  }
  const float budget = (float(maxMa) - led::kLedCount) * 255.0f / 20.0f - normal;
  if (bright == 0 || bright <= budget) return;
  const float k = fmaxf(0.0f, budget / bright);
  for (uint16_t i = 0; i < led::kLedCount; i++) {
    if (!renderer().highlighted(i)) continue;
    for (int c = 0; c < 3; c++) rgb[i * 3 + c] = uint8_t(rgb[i * 3 + c] * k);
  }
}

float serverBrightness() {
  if (link->hasConfig() && active && renderer().boosted()) return 1.0f;
  return link->hasConfig() ? link->config().bright : -1.0f;
}

int statusJson(char* out, size_t cap) {
  static const char* const LINK[] = {"araniyor", "baglaniyor", "bagli"};
  const wl_status_t ws = WiFi.status();
  const char* wifi = ssid.length() == 0 ? "ayarlanmadi" : ws == WL_CONNECTED ? "bagli" : "baglaniyor";
  const String ip = ws == WL_CONNECTED ? WiFi.localIP().toString() : String("");
  String safeSsid = ssid;
  safeSsid.replace("\\", "\\\\");
  safeSsid.replace("\"", "\\\"");
  return snprintf(out, cap,
                  "{\"on\":%d,\"wifi\":\"%s\",\"ip\":\"%s\",\"ssid\":\"%s\",\"yedek\":\"%s\",\"bag\":\"%s\","
                  "\"faz\":%d,\"durumSayisi\":%lu}",
                  active ? 1 : 0, wifi, ip.c_str(), safeSsid.c_str(), backup.c_str(),
                  LINK[int(link->linkState())], link->hasState() ? int(link->latestState().phase) : -1,
                  (unsigned long)link->stats().statesTaken);
}

}  // namespace serverlink
