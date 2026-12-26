#include "shaker.h"

#include <math.h>

namespace shaker {

namespace {

constexpr uint32_t PWM_HZ = 1000;
constexpr uint8_t PWM_BITS = 8;
constexpr uint32_t RAMP_MS = 250;  // yumuşak başlama ve bitiş

bool on = true, pwmOk = false;
float maxPower = 1.0f;
float current = 0;
uint32_t testStart = 0, testLength = 0;
uint32_t lastForward = 0;
uint32_t cmdStart = 0, cmdLength = 0, cmdRamp = 0;
float cmdDuty = 0;

float envelope(uint32_t age, uint32_t length, uint32_t ramp = RAMP_MS) {
  if (ramp == 0) return 1.0f;
  const uint32_t left = length - age;
  float env = 1.0f;
  if (age < ramp) env = float(age) / ramp;
  if (left < ramp) env = fminf(env, float(left) / ramp);
  return env;
}

// Motor shield (L293D + 74HC595): L293D'nin yön girişleri 74HC595'ten gelir. Bu bayt
// gönderilmezse yön girişleri ikisi de aşağıda kalır ve hız pini ne olursa olsun motor dönmez.
// Mandal GPIO27 (shield 12), saat GPIO14 (shield 4), veri GPIO13 (shield 8), shield 7 GND'ye.
constexpr int PIN_SR_LATCH = 27, PIN_SR_CLOCK = 14, PIN_SR_DATA = 13;
constexpr uint8_t FORWARD = 0x27;  // M1..M4 "ileri"
// Bayt yolda bozulursa ya da shield'in elektriği gidip gelirse motor durmasın: dönerken de
// yenilenir. 26 Aralık'taki "bazen hiç dönmüyor" arızasını bu düzeltmedi (kablo ya da besleme şüpheli).
constexpr uint32_t FORWARD_EVERY_MS = 100;

void pin(int p, bool high) {
  digitalWrite(p, high ? HIGH : LOW);
  delayMicroseconds(20);  // seviye çeviriciden geçen hatta kenar yavaş
}

void shieldForward() {
  pinMode(PIN_SR_LATCH, OUTPUT);
  pinMode(PIN_SR_CLOCK, OUTPUT);
  pinMode(PIN_SR_DATA, OUTPUT);
  pin(PIN_SR_LATCH, false);
  for (int i = 7; i >= 0; i--) {
    pin(PIN_SR_CLOCK, false);
    pin(PIN_SR_DATA, (FORWARD >> i) & 1);
    pin(PIN_SR_CLOCK, true);
  }
  pin(PIN_SR_LATCH, true);
}

void write(float d) {
  // Yön baytı her kalkışta yeniden gider: shield karttan sonra elektrik aldıysa açılıştakini kaçırmıştır.
  // Dönerken de yenilenir: bozuk giden bir bayt en çok FORWARD_EVERY_MS sürer.
  const uint32_t now = millis();
  if (d > 0 && (current <= 0 || now - lastForward >= FORWARD_EVERY_MS)) {
    shieldForward();
    lastForward = now;
  }
  current = d;
  if (pwmOk) ledcWrite(kPin, uint32_t(lroundf(d * ((1u << PWM_BITS) - 1))));
}

// Motor %40 güçte kalkmadı, %100'de döndü (25 Aralık denemesi). Deprem önce tam güçle kaldırır,
// sonra gücüne göre MIN_LEVEL ile 1 arasında döner.
constexpr uint32_t KICK_MS = 500;
constexpr float MIN_LEVEL = 0.7f;

float quakeLevel(uint32_t age, float strength) {
  return age < KICK_MS ? 1.0f : MIN_LEVEL + (1.0f - MIN_LEVEL) * constrain(strength, 0.0f, 1.0f);
}

}  // namespace

void begin() {
  // Açılışta pin yüzerken motor tekmelemesin: hemen aşağı.
  pinMode(kPin, OUTPUT);
  digitalWrite(kPin, LOW);
  shieldForward();
  pwmOk = ledcAttach(kPin, PWM_HZ, PWM_BITS);
  write(0);
}

void setEnabled(bool v) {
  on = v;
  if (!on) {
    testLength = 0;
    cmdLength = 0;
    write(0);
  }
}

bool enabled() { return on; }
void setPower(float p) { maxPower = constrain(p, 0.2f, 1.0f); }
float power() { return maxPower; }

void test(uint32_t now, uint32_t ms) {
  testStart = now;
  testLength = ms;
  if (!ms) write(0);
}

void command(uint32_t now, float duty, uint32_t ms, uint32_t rampMs) {
  cmdStart = now;
  cmdLength = ms;
  cmdDuty = constrain(duty, 0.0f, 1.0f);
  cmdRamp = min(rampMs, ms / 2);
}

void stopCommand() { cmdLength = 0; }

void update(uint32_t now, bool active, uint32_t age, uint32_t length, float mag) {
  // Test, anahtardan bağımsız çalışır.
  if (testLength) {
    const uint32_t t = now - testStart;
    if (t < testLength) {
      write(maxPower * envelope(t, testLength));
      return;
    }
    testLength = 0;
  }
  // Sunucunun komutu: yalnız anahtar açıkken.
  if (cmdLength) {
    const uint32_t t = now - cmdStart;
    if (t < cmdLength) {
      write(on && cmdDuty > 0 ? maxPower * quakeLevel(t, cmdDuty) * envelope(t, cmdLength, cmdRamp) : 0);
      return;
    }
    cmdLength = 0;
  }
  if (!on || !active || age >= length) {
    write(0);
    return;
  }
  write(maxPower * quakeLevel(age, mag / 10.0f) * envelope(age, length));
}

bool running() { return current > 0 || testLength; }
float duty() { return current; }

}  // namespace shaker
