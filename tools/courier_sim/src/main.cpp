// Courier simulation on the board with uncut strips (6 horizontal + 6 vertical strips that
// cross, two chains). Couriers drive over the roads with a fading tail and turn at the
// crossings; the empty roads stay dark, the four stores glow in their team colour.
//
// The LED places come from the measured map (M6-led-board/firmware/src/led/
// led_map_data_uncut.h, made from tools/make_led_map/uncut_board.json), so the picture
// follows the calibration. Not the game program.
//
// Serial 115200: `kurye <1-16>`, `hiz <10-400>` (percent), `parlaklik <5-100>`, `durum`.

#include <Arduino.h>

#include "led_map_data_uncut.h"
#include "soc/gpio_reg.h"

namespace {

using led::mapdata::kChainLeds;
using led::mapdata::kLedCount;
using led::mapdata::kLeds;
using led::mapdata::kSegmentCount;
using led::mapdata::kSegments;

struct Rgb {
  uint8_t r, g, b;
};

constexpr int PIN_A = 16, PIN_B = 17;
constexpr int LINES = 6;
constexpr int NODES = LINES * LINES;
constexpr int MAX_CHAIN = kChainLeds[0] > kChainLeds[1] ? kChainLeds[0] : kChainLeds[1];
constexpr uint32_t MAX_MA = 3000;

// --- output: both chains at the same time (the timing of tools/led_calibration) ---------

Rgb frame[kLedCount];
uint32_t zeroMask[MAX_CHAIN * 24];
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
float brightness = 0.6f;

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
  uint32_t sum = 0;
  for (const Rgb& p : frame) sum += p.r + p.g + p.b;
  const float lit = sum * brightness * 20.0f / 255.0f, idle = float(kLedCount);
  float f = brightness;
  if (lit > 0 && lit + idle > MAX_MA) f *= (MAX_MA - idle) / lit;

  const uint32_t pinMask[2] = {1UL << PIN_A, 1UL << PIN_B};
  memset(zeroMask, 0, sizeof(zeroMask));
  for (uint16_t i = 0; i < kLedCount; i++) {
    const Rgb p = frame[i];
    const uint8_t r = p.r * f, g = p.g * f, b = p.b * f;
    const uint32_t word = uint32_t(g) << 16 | uint32_t(r) << 8 | b;  // GRB
    const int at = kLeds[i].index * 24;
    const uint32_t mask = pinMask[kLeds[i].chain];
    for (int bit = 0; bit < 24; bit++)
      if (!(word & (0x800000UL >> bit))) zeroMask[at + bit] |= mask;
  }
  clockOut(pinMask[0] | pinMask[1], MAX_CHAIN * 24);
  delayMicroseconds(300);
}

void add(uint16_t i, Rgb c, float level) {
  Rgb& p = frame[i];
  p.r = min(255, p.r + int(c.r * level));
  p.g = min(255, p.g + int(c.g * level));
  p.b = min(255, p.b + int(c.b * level));
}

// --- road graph from the map ---------------------------------------------------------

struct Seg {
  uint8_t a, b;  // nodes, a west / north
};
Seg segs[kSegmentCount];
uint8_t nodeSegs[NODES][4];
uint8_t nodeSegCount[NODES];
uint16_t nodeLeds[NODES][4];  // the LEDs at a crossing (one of each strip)
uint8_t nodeLedCount[NODES];

void buildGraph() {
  for (uint8_t s = 0; s < kSegmentCount; s++) {
    if (s < 30) {  // h_r_c = r * 5 + c, from node (r, c) to (r, c + 1)
      const int r = s / 5, c = s % 5;
      segs[s] = {uint8_t(r * LINES + c), uint8_t(r * LINES + c + 1)};
    } else {  // v_r_c = 30 + r * 6 + c, from node (r, c) to (r + 1, c)
      const int r = (s - 30) / 6, c = (s - 30) % 6;
      segs[s] = {uint8_t(r * LINES + c), uint8_t((r + 1) * LINES + c)};
    }
    for (uint8_t n : {segs[s].a, segs[s].b})
      if (nodeSegCount[n] < 4) nodeSegs[n][nodeSegCount[n]++] = s;
  }
  for (uint16_t i = 0; i < kLedCount; i++) {
    if (kLeds[i].segment >= 0) continue;
    const float u = kLeds[i].u / 65535.0f * (LINES - 1), v = kLeds[i].v / 65535.0f * (LINES - 1);
    const int c = lroundf(u), r = lroundf(v);
    if (fabsf(u - c) > 0.1f || fabsf(v - r) > 0.1f) continue;
    const int n = r * LINES + c;
    if (nodeLedCount[n] < 4) nodeLeds[n][nodeLedCount[n]++] = i;
  }
}

// --- couriers --------------------------------------------------------------------------

constexpr int MAX_COURIERS = 16;
constexpr int TAIL = 6;
const Rgb TEAM[4] = {{0, 60, 255}, {0, 255, 40}, {170, 0, 255}, {255, 170, 0}};  // blue green purple yellow
const uint8_t STORE_NODE[4] = {0, 5, 30, 35};  // NW NE SW SE (contracts/city_plan.json)

/** A spot on the board: an LED of a road (>= 0) or a crossing (-1 - node). */
using Spot = int16_t;

struct Courier {
  uint8_t seg;
  float t;        // 0 at node a, 1 at node b
  int8_t dir;     // +1 toward b, -1 toward a
  float speed;    // roads per second
  Rgb colour;
  Spot trail[TAIL];  // trail[0] is the head
};

Courier couriers[MAX_COURIERS];
int courierCount = 8;
float speedScale = 1.0f;

Spot spotOf(const Courier& c) {
  const auto& s = kSegments[c.seg];
  const int k = int(c.t * (s.count + 1) + 0.5f) - 1;  // LED from node a
  if (k < 0) return -1 - segs[c.seg].a;
  if (k >= s.count) return -1 - segs[c.seg].b;
  // kLeds of a segment are in chain order; `reversed`: the index grows from node b to a.
  return s.reversed ? s.first + s.count - 1 - k : s.first + k;
}

void enterFrom(Courier& c, uint8_t node, float rest) {
  // At a crossing: straight on or to a side, back only at a dead end.
  uint8_t choice[4], n = 0;
  for (uint8_t i = 0; i < nodeSegCount[node]; i++)
    if (nodeSegs[node][i] != c.seg) choice[n++] = nodeSegs[node][i];
  const uint8_t next = n ? choice[esp_random() % n] : c.seg;
  c.seg = next;
  c.dir = segs[next].a == node ? 1 : -1;
  c.t = c.dir > 0 ? rest : 1.0f - rest;
}

void startCouriers() {
  for (int i = 0; i < MAX_COURIERS; i++) {
    Courier& c = couriers[i];
    const int team = i % 4;
    c.colour = TEAM[team];
    c.speed = 0.45f + (esp_random() % 40) / 100.0f;
    c.seg = nodeSegs[STORE_NODE[team]][0];
    enterFrom(c, STORE_NODE[team], (esp_random() % 100) / 100.0f);
    const Spot s = spotOf(c);
    for (Spot& t : c.trail) t = s;
  }
}

void move(Courier& c, float dt) {
  c.t += c.dir * c.speed * speedScale * dt;
  if (c.t > 1.0f) enterFrom(c, segs[c.seg].b, c.t - 1.0f);
  else if (c.t < 0.0f) enterFrom(c, segs[c.seg].a, -c.t);
  const Spot s = spotOf(c);
  if (s != c.trail[0]) {
    for (int k = TAIL - 1; k > 0; k--) c.trail[k] = c.trail[k - 1];
    c.trail[0] = s;
  }
}

void light(Spot s, Rgb c, float level) {
  if (s >= 0) {
    add(s, c, level);
  } else {
    const int n = -1 - s;
    for (uint8_t k = 0; k < nodeLedCount[n]; k++) add(nodeLeds[n][k], c, level);
  }
}

void draw() {
  memset(frame, 0, sizeof(frame));
  for (uint16_t i = 0; i < kLedCount; i++)  // the stores, softly
    if (kLeds[i].store >= 0) add(i, TEAM[kLeds[i].store & 3], 0.12f);
  for (int i = 0; i < courierCount; i++) {
    const Courier& c = couriers[i];
    for (int k = TAIL - 1; k >= 0; k--) light(c.trail[k], c.colour, k == 0 ? 1.0f : 0.45f / k);
  }
}

// --- serial ----------------------------------------------------------------------------

void command(String line) {
  line.trim();
  const int sp = line.indexOf(' ');
  const String cmd = sp < 0 ? line : line.substring(0, sp);
  const long value = sp < 0 ? -1 : line.substring(sp + 1).toInt();
  if (cmd == "kurye" && value >= 1 && value <= MAX_COURIERS) courierCount = value;
  else if (cmd == "hiz" && value >= 10 && value <= 400) speedScale = value / 100.0f;
  else if (cmd == "parlaklik" && value >= 5 && value <= 100) brightness = value / 100.0f;
  else if (cmd != "durum") {
    Serial.println("komutlar: kurye <1-16>, hiz <10-400>, parlaklik <5-100>, durum");
    return;
  }
  Serial.printf("kurye %d, hiz %d, parlaklik %d\n", courierCount, int(speedScale * 100 + 0.5f),
                int(brightness * 100 + 0.5f));
}

String input;

}  // namespace

void setup() {
  Serial.begin(115200);
  for (int p : {PIN_A, PIN_B}) {
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW);
  }
  buildGraph();
  startCouriers();
  int crossings = 0;
  for (int n = 0; n < NODES; n++) crossings += nodeLedCount[n] > 0;
  Serial.printf("kurye simulasyonu: %d LED, %d yol, %d kavsak\n", kLedCount, kSegmentCount, crossings);
}

void loop() {
  static uint32_t last = millis();
  const uint32_t now = millis();
  const float dt = min(0.1f, (now - last) / 1000.0f);
  last = now;
  for (int i = 0; i < courierCount; i++) move(couriers[i], dt);
  draw();
  show();
  while (Serial.available() > 0) {
    const char ch = Serial.read();
    if (ch == '\n') {
      command(input);
      input = "";
    } else if (ch != '\r' && input.length() < 40) {
      input += ch;
    }
  }
}
