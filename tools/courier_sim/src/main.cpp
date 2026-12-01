// Courier simulation on the board with uncut strips (6 horizontal + 6 vertical strips that
// cross, two chains). Not the game program.
//
// Mode `yaris` (default), a delivery race: each team has a blinking parcel on a road; its two
// couriers race to it on the shortest way and drive around closed roads (red). A delivery
// sends a ring of light over the board. Every minute the leading team's colour washes over
// the board from its store, then the score starts again.
// Mode `serbest`: couriers drive at random, as the first version.
//
// The LED places come from the measured map (M6-led-board/firmware/src/led/
// led_map_data_uncut.h, made from tools/make_led_map/uncut_board.json).
//
// Serial 115200: `mod yaris|serbest`, `kurye <1-16>`, `hiz <10-400>`, `parlaklik <5-100>`,
// `durum`.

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
  if (level <= 0) return;
  if (level > 1) level = 1;
  Rgb& p = frame[i];
  p.r = min(255, p.r + int(c.r * level));
  p.g = min(255, p.g + int(c.g * level));
  p.b = min(255, p.b + int(c.b * level));
}

float ledU(uint16_t i) { return kLeds[i].u / 65535.0f; }
float ledV(uint16_t i) { return kLeds[i].v / 65535.0f; }
float frand(float lo, float hi) { return lo + (hi - lo) * (esp_random() % 10000) / 10000.0f; }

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
    const float u = ledU(i) * (LINES - 1), v = ledV(i) * (LINES - 1);
    const int c = lroundf(u), r = lroundf(v);
    if (fabsf(u - c) > 0.1f || fabsf(v - r) > 0.1f) continue;
    const int n = r * LINES + c;
    if (nodeLedCount[n] < 4) nodeLeds[n][nodeLedCount[n]++] = i;
  }
}

uint8_t otherEnd(uint8_t seg, uint8_t node) { return segs[seg].a == node ? segs[seg].b : segs[seg].a; }

/** A spot on the board: an LED of a road (>= 0) or a crossing (-1 - node). */
using Spot = int16_t;

Spot spotAt(uint8_t seg, float t) {
  const auto& s = kSegments[seg];
  const int k = int(t * (s.count + 1) + 0.5f) - 1;  // LED from node a
  if (k < 0) return -1 - segs[seg].a;
  if (k >= s.count) return -1 - segs[seg].b;
  // kLeds of a segment are in chain order; `reversed`: the index grows from node b to a.
  return s.reversed ? s.first + s.count - 1 - k : s.first + k;
}

void light(Spot s, Rgb c, float level) {
  if (s >= 0) {
    add(s, c, level);
  } else {
    const int n = -1 - s;
    for (uint8_t k = 0; k < nodeLedCount[n]; k++) add(nodeLeds[n][k], c, level);
  }
}

// --- the race --------------------------------------------------------------------------

const Rgb TEAM[4] = {{0, 60, 255}, {0, 255, 40}, {170, 0, 255}, {255, 170, 0}};  // blue green purple yellow
const char* const TEAM_NAME[4] = {"mavi", "yesil", "mor", "sari"};
const uint8_t STORE_NODE[4] = {0, 5, 30, 35};  // NW NE SW SE (contracts/city_plan.json)
constexpr Rgb RED{255, 0, 0};

bool race = true;

struct Parcel {
  bool active;
  uint8_t seg;
  float t;
  uint32_t at;  // when it appears, or appeared
} parcels[4];

struct Closed {
  bool active;
  uint8_t seg;
  uint32_t until;
} closed[3];

struct Ring {
  bool active;
  float u, v;
  Rgb colour;
  uint32_t start;
} rings[6];

int score[4];
uint32_t roundStart = 0, waveStart = 0, nextClosure = 0;
int waveTeam = -1;
constexpr uint32_t ROUND_MS = 60000, WAVE_MS = 3500;

bool isClosed(uint8_t seg) {
  for (const Closed& c : closed)
    if (c.active && c.seg == seg) return true;
  return false;
}

void newParcel(int team, uint32_t now, uint32_t delay) {
  Parcel& p = parcels[team];
  for (int tries = 0; tries < 20; tries++) {
    p.seg = esp_random() % kSegmentCount;
    if (!isClosed(p.seg)) break;
  }
  p.t = frand(0.25f, 0.75f);
  p.at = now + delay;
  p.active = true;
}

void ring(Spot s, Rgb c, uint32_t now) {
  const uint16_t led = s >= 0 ? s : nodeLeds[-1 - s][0];
  for (Ring& r : rings) {
    if (r.active) continue;
    r = {true, ledU(led), ledV(led), c, now};
    return;
  }
}

/** Way from every node to the parcel of `team`, in roads; closed roads only as a last way out. */
void distances(int team, float dist[NODES]) {
  const Parcel& p = parcels[team];
  bool done[NODES] = {};
  for (int n = 0; n < NODES; n++) dist[n] = 1e9f;
  const float cost = isClosed(p.seg) ? 20.0f : 0.0f;
  dist[segs[p.seg].a] = p.t + cost;
  dist[segs[p.seg].b] = 1.0f - p.t + cost;
  for (int round = 0; round < NODES; round++) {
    int best = -1;
    for (int n = 0; n < NODES; n++)
      if (!done[n] && (best < 0 || dist[n] < dist[best])) best = n;
    if (best < 0 || dist[best] >= 1e9f) break;
    done[best] = true;
    for (uint8_t k = 0; k < nodeSegCount[best]; k++) {
      const uint8_t s = nodeSegs[best][k];
      const uint8_t o = otherEnd(s, best);
      const float d = dist[best] + (isClosed(s) ? 20.0f : 1.0f);
      if (d < dist[o]) dist[o] = d;
    }
  }
}

// --- couriers --------------------------------------------------------------------------

constexpr int MAX_COURIERS = 16;
constexpr int TAIL = 6;

struct Courier {
  uint8_t seg;
  float t;      // 0 at node a, 1 at node b
  int8_t dir;   // +1 toward b, -1 toward a
  float speed;  // roads per second
  uint8_t team;
  Spot trail[TAIL];  // trail[0] is the head
};

Courier couriers[MAX_COURIERS];
int courierCount = 8;
float speedScale = 1.0f;

void enterFrom(Courier& c, uint8_t node, float rest) {
  uint8_t next = c.seg;
  const Parcel& p = parcels[c.team];
  if (race && p.active && millis() >= p.at) {
    // The road that brings the courier nearest to its parcel.
    float dist[NODES];
    distances(c.team, dist);
    float best = 1e9f;
    for (uint8_t i = 0; i < nodeSegCount[node]; i++) {
      const uint8_t s = nodeSegs[node][i];
      float d;
      if (s == p.seg) d = segs[s].a == node ? p.t : 1.0f - p.t;
      else d = (isClosed(s) ? 20.0f : 1.0f) + dist[otherEnd(s, node)];
      d += frand(0.0f, 0.05f);  // two equal ways: either
      if (d < best) best = d, next = s;
    }
  } else {
    // Wander: straight on or to a side, not back, not into a closed road if there is another.
    uint8_t choice[4], n = 0;
    for (int pass = 0; pass < 2 && n == 0; pass++)
      for (uint8_t i = 0; i < nodeSegCount[node]; i++) {
        const uint8_t s = nodeSegs[node][i];
        if (s != c.seg && (pass == 1 || !isClosed(s))) choice[n++] = s;
      }
    if (n) next = choice[esp_random() % n];
  }
  c.seg = next;
  c.dir = segs[next].a == node ? 1 : -1;
  c.t = c.dir > 0 ? rest : 1.0f - rest;
}

void startCouriers() {
  for (int i = 0; i < MAX_COURIERS; i++) {
    Courier& c = couriers[i];
    c.team = i % 4;
    c.speed = 0.5f + (esp_random() % 30) / 100.0f;
    c.seg = nodeSegs[STORE_NODE[c.team]][0];
    enterFrom(c, STORE_NODE[c.team], frand(0.0f, 0.9f));
    const Spot s = spotAt(c.seg, c.t);
    for (Spot& t : c.trail) t = s;
  }
}

void deliver(int team, uint32_t now) {
  score[team]++;
  ring(spotAt(parcels[team].seg, parcels[team].t), TEAM[team], now);
  Serial.printf("teslimat: %s | mavi %d  yesil %d  mor %d  sari %d\n", TEAM_NAME[team], score[0], score[1],
                score[2], score[3]);
  newParcel(team, now, 1500);
}

void move(Courier& c, float dt, uint32_t now) {
  const float before = c.t;
  float speed = c.speed * speedScale;
  if (isClosed(c.seg)) speed *= 0.35f;  // through road works, slowly
  c.t += c.dir * speed * dt;
  Parcel& p = parcels[c.team];
  if (race && p.active && now >= p.at && c.seg == p.seg &&
      ((before <= p.t && c.t >= p.t) || (before >= p.t && c.t <= p.t))) {
    deliver(c.team, now);
  }
  if (c.t > 1.0f) enterFrom(c, segs[c.seg].b, c.t - 1.0f);
  else if (c.t < 0.0f) enterFrom(c, segs[c.seg].a, -c.t);
  const Spot s = spotAt(c.seg, c.t);
  if (s != c.trail[0]) {
    for (int k = TAIL - 1; k > 0; k--) c.trail[k] = c.trail[k - 1];
    c.trail[0] = s;
  }
}

void updateWorld(uint32_t now) {
  if (!race) return;
  for (Closed& c : closed)
    if (c.active && now >= c.until) c.active = false;
  if (now >= nextClosure) {
    nextClosure = now + 6000 + esp_random() % 6000;
    for (Closed& c : closed) {
      if (c.active) continue;
      c = {true, uint8_t(esp_random() % kSegmentCount), now + 10000 + esp_random() % 8000};
      break;
    }
  }
  if (waveTeam < 0 && now - roundStart >= ROUND_MS) {
    int best = 0;
    for (int t = 1; t < 4; t++)
      if (score[t] > score[best]) best = t;
    waveTeam = best;
    waveStart = now;
    Serial.printf("tur bitti, kazanan: %s (%d teslimat)\n", TEAM_NAME[best], score[best]);
  }
  if (waveTeam >= 0 && now - waveStart >= WAVE_MS) {
    waveTeam = -1;
    roundStart = now;
    for (int& s : score) s = 0;
  }
}

// --- picture ---------------------------------------------------------------------------

void draw(uint32_t now) {
  memset(frame, 0, sizeof(frame));
  for (uint16_t i = 0; i < kLedCount; i++)  // the stores, softly
    if (kLeds[i].store >= 0) add(i, TEAM[kLeds[i].store & 3], 0.15f);

  if (race) {
    // Closed roads: dim red with a dark gap every third LED that crawls along.
    for (const Closed& c : closed) {
      if (!c.active) continue;
      const auto& s = kSegments[c.seg];
      for (uint8_t k = 0; k < s.count; k++)
        if ((k + now / 300) % 3) add(s.first + k, RED, 0.25f);
    }
    // Parcels: the LED blinks in the team colour, its neighbours glow.
    for (int t = 0; t < 4; t++) {
      const Parcel& p = parcels[t];
      if (!p.active || now < p.at) continue;
      const float pulse = 0.5f + 0.5f * sinf(now / 120.0f);
      light(spotAt(p.seg, p.t), TEAM[t], 0.3f + 0.7f * pulse);
      const float step = 1.0f / (kSegments[p.seg].count + 1);
      light(spotAt(p.seg, p.t - step), TEAM[t], 0.2f * pulse);
      light(spotAt(p.seg, p.t + step), TEAM[t], 0.2f * pulse);
    }
  }

  for (int i = 0; i < courierCount; i++) {
    const Courier& c = couriers[i];
    for (int k = TAIL - 1; k >= 0; k--) light(c.trail[k], TEAM[c.team], k == 0 ? 1.0f : 0.45f / k);
  }

  // Delivery rings: a ring of light that grows from the parcel and fades.
  for (Ring& r : rings) {
    if (!r.active) continue;
    const uint32_t age = now - r.start;
    if (age > 900) {
      r.active = false;
      continue;
    }
    const float radius = 0.03f + 0.4f * age / 900.0f, fade = 1.0f - age / 900.0f;
    for (uint16_t i = 0; i < kLedCount; i++) {
      const float d = hypotf(ledU(i) - r.u, ledV(i) - r.v);
      const float edge = 1.0f - fabsf(d - radius) / 0.05f;
      if (edge > 0) add(i, r.colour, edge * fade);
    }
  }

  // End of a round: the winner's colour washes over the board from its store.
  if (waveTeam >= 0) {
    const uint16_t corner = nodeLeds[STORE_NODE[waveTeam]][0];
    const float u = ledU(corner), v = ledV(corner);
    const float front = 1.6f * (now - waveStart) / float(WAVE_MS);
    for (uint16_t i = 0; i < kLedCount; i++) {
      const float d = hypotf(ledU(i) - u, ledV(i) - v);
      if (d > front) continue;
      const float level = d > front - 0.12f ? 1.0f : 0.35f + 0.25f * sinf((d - front) * 30.0f);
      add(i, TEAM[waveTeam], level);
    }
  }
}

// --- serial ----------------------------------------------------------------------------

void command(String line) {
  line.trim();
  const int sp = line.indexOf(' ');
  const String cmd = sp < 0 ? line : line.substring(0, sp);
  const String arg = sp < 0 ? "" : line.substring(sp + 1);
  const long value = arg.length() ? arg.toInt() : -1;
  if (cmd == "mod" && (arg == "yaris" || arg == "serbest")) race = arg == "yaris";
  else if (cmd == "kurye" && value >= 1 && value <= MAX_COURIERS) courierCount = value;
  else if (cmd == "hiz" && value >= 10 && value <= 400) speedScale = value / 100.0f;
  else if (cmd == "parlaklik" && value >= 5 && value <= 100) brightness = value / 100.0f;
  else if (cmd != "durum") {
    Serial.println("komutlar: mod yaris|serbest, kurye <1-16>, hiz <10-400>, parlaklik <5-100>, durum");
    return;
  }
  Serial.printf("mod %s, kurye %d, hiz %d, parlaklik %d | mavi %d  yesil %d  mor %d  sari %d\n",
                race ? "yaris" : "serbest", courierCount, int(speedScale * 100 + 0.5f),
                int(brightness * 100 + 0.5f), score[0], score[1], score[2], score[3]);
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
  const uint32_t now = millis();
  for (int t = 0; t < 4; t++) newParcel(t, now, 1000 + 400 * t);
  startCouriers();
  roundStart = now;
  nextClosure = now + 4000;
  int crossings = 0;
  for (int n = 0; n < NODES; n++) crossings += nodeLedCount[n] > 0;
  Serial.printf("kurye simulasyonu: %d LED, %d yol, %d kavsak. Mod: teslimat yarisi.\n", kLedCount,
                kSegmentCount, crossings);
}

void loop() {
  static uint32_t last = millis();
  const uint32_t now = millis();
  const float dt = min(0.1f, (now - last) / 1000.0f);
  last = now;
  updateWorld(now);
  for (int i = 0; i < courierCount; i++) move(couriers[i], dt, now);
  draw(now);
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
