// Board program: one program, one main loop (M6 plan #28, section 3.1).
// The order of the steps is fixed and no step waits: at 60 frames per second
// one round is about 16 ms, and a waiting call would stop all LEDs.
//
// M6-1 owns this skeleton. The other packages plug in where their step is.

#include <Arduino.h>
#include <WiFi.h>

#include "led/board_renderer.h"
#include "led/demo_mode.h"
#include "led/fastled_output.h"
#include "led/output_stage.h"
#include "link/link.h"
#include "link/net_arduino.h"
#include "quake/i2c_arduino.h"
#include "quake/motor_shield.h"
#include "quake/mpu6050.h"
#include "quake/quake_unit.h"
#include "quake/shield_pins_arduino.h"
#include "sys/board_console.h"
#include "sys/line_reader.h"
#include "sys/settings_nvs.h"

#if __has_include("secrets.h")
#include "secrets.h"  // Wi-Fi name and password, backup server address (not in git)
#else
#include "secrets.example.h"
#endif

namespace {

constexpr const char* kFirmware = "0.1.0";

boardlink::ArduinoNet net;
boardlink::Link* boardLink = nullptr;

quake::ArduinoShieldPins shieldPins;
quake::MotorShield motorShield(shieldPins);
quake::ArduinoI2c imuBus;
quake::Mpu6050 imu(imuBus);
quake::QuakeUnit* quakeUnit = nullptr;  // made in setup(), after the shield

// M6-3: settings in flash, the LED strips and the USB console.
sys::NvsStore flash;
led::FastLedOutput strips;
led::OutputStage outputStage(strips);
sys::BoardConsole* console = nullptr;  // made in setup(), after the flash is open
sys::LineReader usbLine;
// The longest round of loop() since the last `loop` command. The motion sensor is read once
// per round at most, so a round above 5 ms costs it samples.
uint32_t lastLoopUs = 0;
uint32_t longestLoopUs = 0;

// M6-2 reads its calibration from the same flash values (`set cal.q_...` on the cable).
class CalibrationStore : public quake::SettingsStore {
 public:
  bool getFloat(const char* key, float& out) const override { return flash.getFloat(key, out); }
  void putFloat(const char* key, float value) override { flash.putFloat(key, value); }
};

uint32_t lastStatusMs = 0;
uint32_t usedStateVersion = 0;
uint32_t usedConfigVersion = 0;

quake::VibrateCommand toCommand(const boardlink::VibrateCmd& v) {
  quake::VibrateCommand c;
  c.mask = v.mask;
  c.duty = v.duty;
  c.ms = v.ms;
  c.rampMs = v.rampMs;
  return c;
}

// Hit detector -> server. QuakeEvent and QuakeOut have the same fields (#60, M6-1).
void sendQuake(const quake::QuakeEvent& e, void*) {
  boardlink::QuakeOut q;
  q.id = e.id;
  q.motor = e.src == quake::Source::Motor;
  q.peakG = e.peakG;
  q.mag = e.mag;
  q.u = e.u;
  q.v = e.v;
  q.zone = e.zone;
  q.conf = e.conf;
  boardLink->sendQuake(q);
}

void sendSamples(int hz, const float* values, int count, void*) {
  boardLink->sendSensor(uint16_t(hz), values, size_t(count));
}

// M6-4: drawing. Build with -DM6_DEMO=1 for the demo mode (a whole game with no server).
#ifndef M6_DEMO
#define M6_DEMO 0
#endif
led::BoardRenderer renderer;
led::DemoMode demo;
led::Frame frame;
uint32_t lastFrameMs = 0;
constexpr uint32_t kFrameMs = 16;  // 60 frames per second

}  // namespace

void setup() {
  // First: the motor speed pins float until here and the shield may read that as "on".
  const bool shieldOk = motorShield.begin();

  Serial.begin(115200);
  if (!shieldOk) Serial.println("motor shield: a PWM pin did not start, that motor stays off");

  // Settings of this board (M6-3). Without flash the values of secrets.h are used.
  if (!flash.begin()) Serial.println("settings: flash did not open, using the built-in values");
  static sys::SettingsConsole settings(flash, sys::Settings{WIFI_SSID, WIFI_PASSWORD, BACKUP_SERVER, {}});
  outputStage.begin();
  static sys::BoardConsole usbConsole(settings, outputStage);
  console = &usbConsole;

  // Motion sensor. If it does not answer, the board runs without hit detection and the
  // driver tries again about once a second. Calibration: from the settings, read once here.
  imuBus.begin();
  if (imu.begin()) Serial.printf("motion sensor: ok, id 0x%02X\n", imu.whoAmI());
  else Serial.printf("motion sensor: not found (id 0x%02X), will try again\n", imu.whoAmI());
  static quake::QuakeUnit unit(imu, motorShield, quake::loadCalibration(CalibrationStore{}));
  unit.onEvent(sendQuake, nullptr);
  unit.onSamples(sendSamples, nullptr);
  quakeUnit = &unit;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(settings.settings().wifiSsid.c_str(), settings.settings().wifiPass.c_str());  // does not wait

  boardlink::LinkSettings s;
  s.backupHost = settings.settings().backupHost;
  s.fw = kFirmware;
  static boardlink::Link link(net, s);
  boardLink = &link;
  outputStage.setConfig(link.config().bright, link.config().maxMa);
}

void loop() {
  const uint32_t startUs = micros();
  if (lastLoopUs != 0 && startUs - lastLoopUs > longestLoopUs) longestLoopUs = startUs - lastLoopUs;
  lastLoopUs = startUs;
  const uint32_t now = millis();
  boardlink::Link& link = *boardLink;

  // 1. Network: read everything that came, answer at once (M6-1).
  link.poll(now);
  const bool connected = link.linkState() == boardlink::LinkState::Connected;

  // 2 and 3. Sensor, hit detector and motors (M6-2). New vibrate commands come from
  //    link.takeVibrate(); a new one replaces the running one. The unit reads the sensor at
  //    200 Hz, sends events with link.sendQuake() and the graph groups with link.sendSensor().
  //    While the link is not connected the motors stop at once.
  boardlink::VibrateCmd cmd;
  while (link.takeVibrate(cmd)) quakeUnit->vibrate(toCommand(cmd), now);
  quakeUnit->loop(micros(), now, connected);

  // 4. One LED frame (M6-4 draws, M6-3 sends to the strips).
  //    The LED part reads only: link.latestState(), link.config(), link.linkState().
  // States are taken at once; the frame is drawn at most 60 times per second.
  const bool drawNow = now - lastFrameMs >= kFrameMs;
  if (drawNow) lastFrameMs = now;
  if (M6_DEMO) {
    const led::DemoFrame d = demo.step(now);
    if (d.newState) renderer.onState(d.state, now);
    renderer.setWinners(d.winners);
    if (drawNow) renderer.draw(frame, now, link.config(), d.link);
  } else {
    if (link.stateVersion() != usedStateVersion) {
      usedStateVersion = link.stateVersion();
      renderer.onState(link.latestState(), now);
      renderer.setWinners(link.latestState().winners);  // `win` of the S message, 0 outside phase 4
    }
    if (drawNow) renderer.draw(frame, now, link.config(), link.linkState());
  }
  if (link.configVersion() != usedConfigVersion) {
    usedConfigVersion = link.configVersion();
    outputStage.setConfig(link.config().bright, link.config().maxMa);
  }
  if (drawNow) outputStage.send(frame, now);

  // 5. Reports (M6-3 fills the status, M6-1 sends it).
  if (now - lastStatusMs >= 1000) {
    lastStatusMs = now;
    boardlink::StatusOut st;
    st.fw = kFirmware;
    st.rssi = static_cast<int16_t>(WiFi.RSSI());
    st.heap = ESP.getFreeHeap();
    st.fps = outputStage.fps();
    st.maEst = sys::statusMa(outputStage.maEst());
    st.err = outputStage.errors(now);
    link.sendStatus(st);
  }

  // 6. USB console (M6-3): only the characters that are already there.
  while (Serial.available() > 0) {
    if (usbLine.add(static_cast<char>(Serial.read()))) {
      const std::string line = usbLine.take();
      if (line == "loop") {
        Serial.printf("longest loop %lu us\n", static_cast<unsigned long>(longestLoopUs));
        longestLoopUs = 0;
        lastLoopUs = 0;  // the round that printed does not count
      } else {
        Serial.println(console->handle(line, now).c_str());
      }
    }
  }
  if (console->restartRequested()) {
    quakeUnit->loop(micros(), now, false);  // stops the motors
    Serial.flush();
    ESP.restart();
  }
}
