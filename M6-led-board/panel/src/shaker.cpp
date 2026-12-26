#include "shaker.h"

#include <math.h>

#include "motor_kick.h"

namespace shaker {

namespace {

constexpr uint32_t PWM_HZ = 1000;
constexpr uint8_t PWM_BITS = 8;
constexpr uint32_t RAMP_MS = 250;  // yumuşak başlama ve bitiş

bool on = true, pwmOk = false;
float maxPower = 1.0f;
volatile float target = 0;  // ana döngü yazar, motor görevi uygular
uint32_t testStart = 0, testLength = 0;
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
constexpr uint8_t FORWARD = 0x27, REVERSE = 0xD8;  // M1..M4 "ileri", hepsi "geri"
// Bayt yolda bozulursa ya da shield'in elektriği gidip gelirse motor durmasın: dönerken de
// yenilenir. 26 Aralık'taki "bazen hiç dönmüyor" arızasını bu düzeltmedi (kablo ya da besleme şüpheli).
constexpr uint32_t DIRECTION_EVERY_MS = 100;

void pin(int p, bool high) {
  digitalWrite(p, high ? HIGH : LOW);
  delayMicroseconds(20);  // seviye çeviriciden geçen hatta kenar yavaş
}

void shieldDirection(bool reverse) {
  const uint8_t bits = reverse ? REVERSE : FORWARD;
  pinMode(PIN_SR_LATCH, OUTPUT);
  pinMode(PIN_SR_CLOCK, OUTPUT);
  pinMode(PIN_SR_DATA, OUTPUT);
  pin(PIN_SR_LATCH, false);
  for (int i = 7; i >= 0; i--) {
    pin(PIN_SR_CLOCK, false);
    pin(PIN_SR_DATA, (bits >> i) & 1);
    pin(PIN_SR_CLOCK, true);
  }
  pin(PIN_SR_LATCH, true);
}

void write(float d) { target = d; }

/**
 * Pinlere yalnız bu görev yazar. Ayrı görevdir, çünkü kalkıştaki vuruşlar 60 ms, ana döngünün
 * bir turu ise ~65 ms sürer.
 */
void task(void*) {
  constexpr uint32_t PERIOD_MS = 5;
  Starter starter;
  float level = 0;
  bool reverse = false;
  uint32_t sentAt = 0;
  TickType_t wake = xTaskGetTickCount();
  for (;;) {
    vTaskDelayUntil(&wake, pdMS_TO_TICKS(PERIOD_MS));
    const uint32_t now = millis();
    const Drive d = starter.step(now, target, maxPower);
    // Durma ve yön değişiminde önce güç kesilir.
    if (d.level <= 0 && level > 0) ledcWrite(kPin, 0);
    // Yön baytı her kalkışta yeniden gider: shield karttan sonra elektrik aldıysa açılıştakini
    // kaçırmıştır. Dönerken de yenilenir: bozuk giden bir bayt en çok DIRECTION_EVERY_MS sürer.
    if (d.reverse != reverse || (d.level > 0 && (level <= 0 || now - sentAt >= DIRECTION_EVERY_MS))) {
      shieldDirection(d.reverse);
      reverse = d.reverse;
      sentAt = now;
    }
    if (d.level > 0 && d.level != level) ledcWrite(kPin, uint32_t(lroundf(d.level * ((1u << PWM_BITS) - 1))));
    level = d.level;
  }
}

// Motor %40 güçte kalkmadı, %100'de döndü (25 Aralık denemesi). Bu yüzden deprem, gücüne göre
// MIN_LEVEL ile 1 arasında döner. Kalkış her zaman tam güçledir (motor_kick.h).
constexpr float MIN_LEVEL = 0.7f;

float quakeLevel(float strength) { return MIN_LEVEL + (1.0f - MIN_LEVEL) * constrain(strength, 0.0f, 1.0f); }

}  // namespace

void begin() {
  // Açılışta pin yüzerken motor tekmelemesin: hemen aşağı.
  pinMode(kPin, OUTPUT);
  digitalWrite(kPin, LOW);
  shieldDirection(false);
  pwmOk = ledcAttach(kPin, PWM_HZ, PWM_BITS);
  if (!pwmOk) return;
  ledcWrite(kPin, 0);
  xTaskCreatePinnedToCore(task, "motor", 3072, nullptr, 3, nullptr, 1);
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
      write(on && cmdDuty > 0 ? maxPower * quakeLevel(cmdDuty) * envelope(t, cmdLength, cmdRamp) : 0);
      return;
    }
    cmdLength = 0;
  }
  if (!on || !active || age >= length) {
    write(0);
    return;
  }
  write(maxPower * quakeLevel(mag / 10.0f) * envelope(age, length));
}

bool running() { return target > 0 || testLength; }
float duty() { return target; }

}  // namespace shaker
