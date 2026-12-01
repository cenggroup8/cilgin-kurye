// LED calibration firmware: the ESP32 side of tools/led_calibration/index.html.
// It shows on two WS2812B chains exactly the frame the PC sends and nothing else.
//
// Serial 115200, one command per line:
//   ?                      -> "kalibrasyon 1 <max LEDs per chain>"
//   n <a> <b>              LEDs to send on chain A and chain B (1..max)
//   c                      all LEDs off (in memory)
//   p <ch> <i> <r> <g> <b> one LED, ch 0 = A, 1 = B
//   f <ch> <i0> <i1> <r> <g> <b>  LEDs i0..i1
//   o grb|rgb              colour order
//   a <mA>                 current limit
//   pin <a> <b>            data pins of chain A and B
//   s                      send the frame to the LEDs -> "ok" when done
// Errors: "hata <line>". While the frame goes out (up to 20 ms) the serial port cannot
// receive, so the PC waits for "ok" after "s" before it sends more.

#include <Arduino.h>

#include "soc/gpio_reg.h"

namespace {

constexpr int MAX = 640;

struct Rgb {
  uint8_t r, g, b;
};

Rgb frame[2][MAX];
int length[2] = {600, 600};
int pins[2] = {16, 17};
bool grbOrder = true;
uint32_t maxMa = 4000;

uint32_t zeroMask[MAX * 24];
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

void IRAM_ATTR clockOut(uint32_t all, int bits) {
  portENTER_CRITICAL(&mux);
  uint32_t start = ESP.getCycleCount() - 300;
  for (int i = 0; i < bits; i++) {
    const uint32_t zero = zeroMask[i];
    while (ESP.getCycleCount() - start < 300) {}  // 1.25 us per bit at 240 MHz
    start = ESP.getCycleCount();
    REG_WRITE(GPIO_OUT_W1TS_REG, all);
    while (ESP.getCycleCount() - start < 84) {}  // a 0 ends here (0.35 us)
    REG_WRITE(GPIO_OUT_W1TC_REG, zero);
    while (ESP.getCycleCount() - start < 168) {}  // a 1 ends here (0.7 us)
    REG_WRITE(GPIO_OUT_W1TC_REG, all);
  }
  portEXIT_CRITICAL(&mux);
}

void show() {
  // Power limit: 20 mA per colour at 255 and 1 mA per LED that is off.
  uint32_t sum = 0;
  for (int c = 0; c < 2; c++)
    for (int i = 0; i < length[c]; i++) sum += frame[c][i].r + frame[c][i].g + frame[c][i].b;
  const float lit = sum * 20.0f / 255.0f;
  const float idle = float(length[0] + length[1]);
  float f = 1.0f;
  if (lit > 0 && lit + idle > maxMa) f = maxMa > idle ? (maxMa - idle) / lit : 0.0f;

  const int count = max(length[0], length[1]);
  const uint32_t pinMask[2] = {1UL << pins[0], 1UL << pins[1]};
  memset(zeroMask, 0, sizeof(uint32_t) * count * 24);
  for (int c = 0; c < 2; c++) {
    for (int i = 0; i < count; i++) {
      const Rgb p = i < length[c] ? frame[c][i] : Rgb{0, 0, 0};
      const uint8_t r = p.r * f, g = p.g * f, b = p.b * f;
      const uint32_t word = grbOrder ? (uint32_t(g) << 16 | uint32_t(r) << 8 | b)
                                     : (uint32_t(r) << 16 | uint32_t(g) << 8 | b);
      for (int bit = 0; bit < 24; bit++)
        if (!(word & (0x800000UL >> bit))) zeroMask[i * 24 + bit] |= pinMask[c];
    }
  }
  clockOut(pinMask[0] | pinMask[1], count * 24);
  delayMicroseconds(300);  // reset gap
}

void setPins(int a, int b) {
  pins[0] = a;
  pins[1] = b;
  for (int p : pins) {
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW);
  }
}

bool okPin(int p) { return p >= 0 && p <= 33 && p != 1 && p != 3 && !(p >= 6 && p <= 11); }
bool okColour(long v) { return v >= 0 && v <= 255; }

bool run(char* line) {
  long v[6];
  char word[8];
  switch (line[0]) {
    case '?':
      Serial.printf("kalibrasyon 1 %d\n", MAX);
      return true;
    case 'c':
      memset(frame, 0, sizeof(frame));
      return true;
    case 's':
      show();
      Serial.println("ok");
      return true;
    case 'n':
      if (sscanf(line + 1, "%ld %ld", &v[0], &v[1]) != 2 || v[0] < 1 || v[0] > MAX || v[1] < 1 ||
          v[1] > MAX)
        return false;
      length[0] = v[0];
      length[1] = v[1];
      return true;
    case 'p':
      if (line[1] == 'i') {
        if (sscanf(line, "pin %ld %ld", &v[0], &v[1]) != 2 || !okPin(v[0]) || !okPin(v[1]) ||
            v[0] == v[1])
          return false;
        setPins(v[0], v[1]);
        return true;
      }
      if (sscanf(line + 1, "%ld %ld %ld %ld %ld", &v[0], &v[1], &v[2], &v[3], &v[4]) != 5 ||
          v[0] < 0 || v[0] > 1 || v[1] < 0 || v[1] >= MAX || !okColour(v[2]) ||
          !okColour(v[3]) || !okColour(v[4]))
        return false;
      frame[v[0]][v[1]] = {uint8_t(v[2]), uint8_t(v[3]), uint8_t(v[4])};
      return true;
    case 'f':
      if (sscanf(line + 1, "%ld %ld %ld %ld %ld %ld", &v[0], &v[1], &v[2], &v[3], &v[4], &v[5]) !=
              6 ||
          v[0] < 0 || v[0] > 1 || v[1] < 0 || v[2] >= MAX || v[1] > v[2] || !okColour(v[3]) ||
          !okColour(v[4]) || !okColour(v[5]))
        return false;
      for (long i = v[1]; i <= v[2]; i++)
        frame[v[0]][i] = {uint8_t(v[3]), uint8_t(v[4]), uint8_t(v[5])};
      return true;
    case 'o':
      if (sscanf(line + 1, "%7s", word) != 1) return false;
      if (!strcmp(word, "grb")) grbOrder = true;
      else if (!strcmp(word, "rgb")) grbOrder = false;
      else return false;
      return true;
    case 'a':
      if (sscanf(line + 1, "%ld", &v[0]) != 1 || v[0] < 500 || v[0] > 20000) return false;
      maxMa = v[0];
      return true;
    default:
      return false;
  }
}

char line[96];
int used = 0;

}  // namespace

void setup() {
  Serial.setRxBufferSize(4096);
  Serial.begin(115200);
  setPins(pins[0], pins[1]);
  show();  // the strips keep their last colours through a reset: switch them off
  Serial.println("kalibrasyon hazir");
}

void loop() {
  while (Serial.available() > 0) {
    const char ch = Serial.read();
    if (ch == '\r') continue;
    if (ch != '\n') {
      if (used < int(sizeof(line)) - 1) line[used++] = ch;
      continue;
    }
    line[used] = 0;
    if (used > 0 && !run(line)) Serial.printf("hata %s\n", line);
    used = 0;
  }
}
