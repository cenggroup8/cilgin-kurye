#include "shaker.h"

#include <math.h>

namespace shaker {

namespace {

constexpr uint32_t PWM_HZ = 1000;
constexpr uint8_t PWM_BITS = 8;
constexpr uint32_t RAMP_MS = 250;  // yumuşak başlama ve bitiş

bool on = false, pwmOk = false;
float maxPower = 1.0f;
float current = 0;
uint32_t testStart = 0, testLength = 0;
uint32_t cmdStart = 0, cmdLength = 0, cmdRamp = 0;
float cmdDuty = 0;

void write(float d) {
  current = d;
  if (pwmOk) ledcWrite(kPin, uint32_t(lroundf(d * ((1u << PWM_BITS) - 1))));
}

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

void pin(int p, bool high) {
  digitalWrite(p, high ? HIGH : LOW);
  delayMicroseconds(5);  // seviye çeviriciden geçen hatta kenar yavaş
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
      write(on ? maxPower * cmdDuty * envelope(t, cmdLength, cmdRamp) : 0);
      return;
    }
    cmdLength = 0;
  }
  if (!on || !active || age >= length) {
    write(0);
    return;
  }
  // Güç 1: en yüksek gücün %45'i, güç 10: tamamı.
  const float strength = constrain(0.39f + 0.061f * mag, 0.0f, 1.0f);
  write(maxPower * strength * envelope(age, length));
}

bool running() { return current > 0 || testLength; }
float duty() { return current; }

}  // namespace shaker
