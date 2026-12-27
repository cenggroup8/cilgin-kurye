#include "server_link.h"

#include <Preferences.h>
#include <WiFi.h>

#include <cmath>

#include "boost.h"
#include "shaker.h"
#include "team/led/board_renderer.h"
#include "team/led/post_process.h"
#include "team/link/link.h"
#include "team/link/net_arduino.h"
#include "wifi_join.h"

namespace serverlink {

namespace {

constexpr const char* kFw = "panel-0.1.0";
constexpr uint32_t STATUS_MS = 1000;
constexpr uint32_t SENSOR_MS = 100;  // 10 ornek grubu / sn (board_protocol.md bolum 9)

Preferences prefs;
String backup;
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
  s.noStateMs = 2500;  // telefon hotspot'u 1-1,5 sn duraklayabiliyor; ekran her seferinde sonmesin
  delete link;
  link = new boardlink::Link(*net, s);
  usedVersion = 0;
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
  backup = prefs.getString("host", "");
  active = prefs.getBool("on", false);
  net = new boardlink::ArduinoNet(localPort);
  makeLink();
  Serial.printf("sunucu modu %s (yedek adres: %s)\n", active ? "acik" : "kapali",
                backup.length() ? backup.c_str() : "yok");
}

bool on() { return active; }

bool found() { return active && link->linkState() == boardlink::LinkState::Connected; }

void setOn(bool v) {
  if (v == active) return;
  active = v;
  prefs.putBool("on", v);
  if (!v) shaker::stopCommand();
  usedVersion = 0;
}

void setBackupHost(const String& host) {
  String h = host;
  h.trim();  // seri port: `sunucu yedek <ip>` başta boşluk bırakıyor
  if (h == backup) return;  // acik baglanti bosuna kopmasin
  backup = h;
  prefs.putString("host", backup);
  makeLink();
}

void poll(uint32_t now, uint16_t fps, uint32_t maEst) {
  wifi::poll(now, active, found());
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

/**
 * 3, 2, 1: her rakamla motorlar kısa bir titrer. 1'den sonra renkler yayılırken uzun titrer, oyun başlayınca
 * durur. Kart kendisi başlatır, ışıkla aynı anda olsun. Titreşim sunucuya bildirilmez ve sensör o sırada
 * kapalıdır (main.cpp), yani deprem sayılmaz.
 */
static void shakeCountdown(uint32_t now) {
  constexpr uint32_t PULSE_MS = 900;     // kalkıştaki ileri-geri sarsma 800 ms sürer (motor_kick.h)
  constexpr uint32_t GO_MAX_MS = 2000;   // yayılma 1,2 sn; onu oyunun başlaması bitirir
  static uint8_t shown = 0;
  const uint8_t step = renderer().countdownStep();
  if (step == shown) return;
  if (step) shaker::command(now, 1.0f, step == led::BoardRenderer::kGo ? GO_MAX_MS : PULSE_MS, 0);
  else shaker::stopCommand();  // oyun başladı ya da geri sayım yarıda kesildi
  shown = step;
}

void render(uint32_t now, uint8_t* rgb, float brightness, uint32_t maxMa) {
  static led::Frame frame;
  if (link->stateVersion() != usedVersion) {
    usedVersion = link->stateVersion();
    renderer().onState(link->latestState(), now);
    renderer().setWinners(link->latestState().winners);
    shakeCountdown(now);
  }
  renderer().draw(frame, now, link->config(), link->linkState());
  if (link->hasConfig()) brightness = link->config().bright;
  static float sceneLevel = 1.0f;
  boost::finish(renderer(), frame, brightness, maxMa, sceneLevel, rgb);
}

float serverBrightness() {
  return link->hasConfig() ? link->config().bright : -1.0f;
}

int statusJson(char* out, size_t cap) {
  static const char* const LINK[] = {"araniyor", "baglaniyor", "bagli"};
  const String ip = wifi::connected() ? WiFi.localIP().toString() : String("");
  String safeSsid = wifi::current();
  safeSsid.replace("\\", "\\\\");
  safeSsid.replace("\"", "\\\"");
  return snprintf(out, cap,
                  "{\"on\":%d,\"wifi\":\"%s\",\"ip\":\"%s\",\"ssid\":\"%s\",\"sorun\":\"%s\",\"yedek\":\"%s\",\"bag\":\"%s\","
                  "\"faz\":%d,\"durumSayisi\":%lu}",
                  active ? 1 : 0, wifi::stateName(), ip.c_str(), safeSsid.c_str(), wifi::problem(), backup.c_str(),
                  LINK[int(link->linkState())], link->hasState() ? int(link->latestState().phase) : -1,
                  (unsigned long)link->stats().statesTaken);
}

}  // namespace serverlink
