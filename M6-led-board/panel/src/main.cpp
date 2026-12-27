// Board panel: the ESP32 makes its own Wi-Fi network, serves the panel page and plays the
// animations itself. No server and no other module is needed for that. In server mode
// (server_link.h, I10) it also joins a Wi-Fi network, finds the game server and shows the game.
// For the board with uncut strips (6 horizontal + 6 vertical, two chains). See ../README.md.
//
// The drive and race modes come from tools/courier_sim (branch feat/m6-uncut-board); the
// game view uses a copy of the M6 drawing code (src/team); the LED tests are in led_tests.h.
//
// Serial 115200: `mod yaris|serbest`, `kurye <1-16>`, `hiz <10-400>`, `parlaklik <5-100>`,
// `deprem`, `durum`, `izle [kapa]`, `vurus`, `motor ac|kapa|test`, `sunucu ac|kapa`, `sunucu yedek <ip>`,
// `wifi <ad> <sifre>`, `aglar`, `unut <ad>`.

#include <Arduino.h>
#include <DNSServer.h>
#include <WebServer.h>
#include <WiFi.h>
#include <esp_task_wdt.h>

#include "boot_log.h"
#include "game_mode.h"
#include "hit_sensor.h"
#include "shaker.h"
#include "panel_net.h"
#include "panel_page.h"
#include "server_link.h"
#include "strip_out.h"
#include "team/led/led_map_data_uncut.h"
#include "wifi_join.h"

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
static_assert(MAX_CHAIN <= strip::MAX_LEDS, "strip_out.h: MAX_LEDS");

// --- output: hardware timing (RMT, strip_out.h), one chain after the other -----

Rgb frame[kLedCount];
float brightness = 0.25f;
strip::Chain hw[2] = {strip::Chain(PIN_A, kChainLeds[0]), strip::Chain(PIN_B, kChainLeds[1])};

uint32_t lastMa = 0;  // son karenin tahmini akimi

/** Sunucu modunda sunucunun parlakligi (admin `board.brightness`), yoksa panelinki. */
bool finished = false;  // bu karede parlaklik zaten uygulandi (sunucu modu, boost.h)

float outBrightness() {
  if (finished) return 1.0f;
  const float b = serverlink::on() ? serverlink::serverBrightness() : -1.0f;
  return b > 0 ? b : brightness;
}

// `izle`: karta gönderilen ışığın ani değişimini ve geciken kareleri yazar. Tahta parlarken burada
// bir şey yoksa sorun yazılımda değil, beslemede ya da veri kablosundadır.
bool watching = false;

void watchLight() {
  static uint32_t before = 0, at = 0, reportAt = 0, low = UINT32_MAX, high = 0, gap = 0;
  const uint32_t now = millis();
  if (watching) {
    const uint32_t d = lastMa > before ? lastMa - before : before - lastMa;
    if (d > 40 && d > before / 12) Serial.printf("[%lu ms] isik %lu -> %lu mA\n", (unsigned long)now, (unsigned long)before, (unsigned long)lastMa);
    if (now - at > 150) Serial.printf("[%lu ms] kare %lu ms gecikti\n", (unsigned long)now, (unsigned long)(now - at));
    low = min(low, lastMa), high = max(high, lastMa), gap = max(gap, now - at);
    if (now - reportAt >= 5000) {
      Serial.printf("[%lu ms] son 5 sn: %lu-%lu mA, en uzun kare %lu ms, bos bellek %u, acilis nedeni %d\n", (unsigned long)now,
                    (unsigned long)low, (unsigned long)high, (unsigned long)gap, unsigned(ESP.getFreeHeap()), int(esp_reset_reason()));
      reportAt = now, low = UINT32_MAX, high = 0, gap = 0;
    }
  }
  before = lastMa, at = now;
}

void show() {
  uint32_t sum = 0;
  for (const Rgb& p : frame) sum += p.r + p.g + p.b;
  const float bright = outBrightness();
  const float lit = sum * bright * 20.0f / 255.0f, idle = float(kLedCount);
  float f = bright;
  if (lit > 0 && lit + idle > MAX_MA) f *= (MAX_MA - idle) / lit;

  lastMa = uint32_t(sum * f * 20.0f / 255.0f + idle);
  watchLight();

  for (uint16_t i = 0; i < kLedCount; i++) {
    const Rgb p = frame[i];
    hw[kLeds[i].chain].set(kLeds[i].index, uint8_t(p.r * f), uint8_t(p.g * f), uint8_t(p.b * f));
  }
  for (auto& h : hw) h.show();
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

bool race = false;  // sakin acilis: serbest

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

bool off = false;
bool gameOn = false;  // oyun modu (ekibin cizim kodu)

// Deprem (yalniz animasyon): merkezden buyuyup dagilan daireler. Bitince iz kalmaz.
constexpr uint32_t WAVE_LIFE_MS = 1800, WAVE_GAP_MS = 800;
constexpr int WAVES = 5;
constexpr uint32_t QUAKE_MS = (WAVES - 1) * WAVE_GAP_MS + WAVE_LIFE_MS;  // 5 sn (M1 quake.duration_s)
struct Quake {
  bool on;
  float u, v, mag, radius;
  uint32_t start;
} quake;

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
  uint32_t fallenUntil;  // depremde dusen kurye bekler
};

Courier couriers[MAX_COURIERS];
int courierCount = 4;
float speedScale = 0.5f;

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
  if (c.fallenUntil) {
    if (int32_t(now - c.fallenUntil) < 0) return;
    c.fallenUntil = 0;
  }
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
    if (c.fallenUntil) {
      light(c.trail[0], TEAM[c.team], (now / 180) % 2 ? 1.0f : 0.1f);
      continue;
    }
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

// --- earthquake ------------------------------------------------------------------------

const Rgb QUAKE_COLOUR{255, 120, 25};

uint16_t quakeFrames = 0;

void startQuakeAt(float u, float v, int mag, uint32_t now) {
  quake = {true, u, v, float(mag), mag * 0.05f, now};  // guc 7: tahtanin ucte biri
  for (int i = 0; i < courierCount; i++) {
    const Spot sp = couriers[i].trail[0];
    const uint16_t led = sp >= 0 ? sp : nodeLeds[-1 - sp][0];
    if (hypotf(ledU(led) - quake.u, ledV(led) - quake.v) <= quake.radius)
      couriers[i].fallenUntil = now + QUAKE_MS;
  }
  quakeFrames = 0;
}

void startQuake(int zone, int mag, uint32_t now) {
  // 3 x 3 bolge, 0 = kuzeybati (board_protocol.md): merkez bolgenin ortasi.
  startQuakeAt((zone % 3 + 0.5f) / 3.0f, (zone / 3 + 0.5f) / 3.0f, mag, now);
  Serial.printf("deprem: bolge %d, guc %d\n", zone, mag);
}

void stopQuake() {
  quake.on = false;
  for (Courier& c : couriers) c.fallenUntil = 0;
}

void updateQuake(uint32_t now) {
  if (quake.on && now - quake.start >= QUAKE_MS) {
    quake.on = false;
    Serial.printf("deprem bitti: %lu ms, %u kare cizildi\n", (unsigned long)(now - quake.start),
                  unsigned(quakeFrames));
  }
}

// Dusen surucu: bulundugu yerde takim renginde yanip sonen leke.
void drawFallen(float u, float v, Rgb colour, uint32_t now) {
  const bool bright = (now / 200) % 2;
  for (uint16_t i = 0; i < kLedCount; i++) {
    const float d = hypotf(ledU(i) - u, ledV(i) - v);
    if (d >= 0.035f) continue;
    Rgb& p = frame[i];
    const float level = bright ? 1.0f - d / 0.07f : 0.12f;
    p = {uint8_t(colour.r * level), uint8_t(colour.g * level), uint8_t(colour.b * level)};
  }
}

void drawQuake(uint32_t now) {
  if (!quake.on) return;
  quakeFrames++;
  const uint32_t age = now - quake.start;
  const uint32_t left = QUAKE_MS - min(age, QUAKE_MS);
  const float ending = left < 800 ? left / 800.0f : 1.0f;  // son 0,8 sn'de yumusakca diner

  // Sarsinti: butun goruntu hizli hizli kisilip acilir; sonda normale doner.
  const float jolt = 0.45f + 0.25f * sinf(age * 0.031f) * sinf(age * 0.0127f + 1.0f);
  const float under = 1.0f - ending * (1.0f - jolt);
  for (Rgb& p : frame) p = {uint8_t(p.r * under), uint8_t(p.g * under), uint8_t(p.b * under)};

  // Etki alaninda titreme: 90 ms'de bir degisen turuncu kivilcimlar.
  const uint32_t beat = age / 90;
  for (uint16_t i = 0; i < kLedCount; i++) {
    const float d = hypotf(ledU(i) - quake.u, ledV(i) - quake.v);
    if (d >= quake.radius) continue;
    const uint32_t mix = (i * 2654435761u) ^ (beat * 40503u);
    if ((mix >> 8) % 4 == 0) add(i, QUAKE_COLOUR, 0.45f * ending * (1.0f - 0.6f * d / quake.radius));
  }

  const float reach = 0.35f + 0.115f * quake.mag;  // guc 10: tahtanin obur kosesine kadar
  const float power = 0.55f + 0.045f * quake.mag;
  for (int w = 0; w < WAVES; w++) {
    if (age < w * WAVE_GAP_MS) continue;
    const float life = (age - w * WAVE_GAP_MS) / float(WAVE_LIFE_MS);
    if (life >= 1.0f) continue;
    const float radius = reach * (1.0f - (1.0f - life) * (1.0f - life));  // hizli cikar, yavaslar
    const float width = 0.05f + 0.07f * life;                             // yayildikca dagilir
    const float fade = (1.0f - life) * power * (1.0f - 0.1f * w);         // sonraki dalgalar zayif
    for (uint16_t i = 0; i < kLedCount; i++) {
      const float d = hypotf(ledU(i) - quake.u, ledV(i) - quake.v) - radius;
      const float edge = 1.0f - fabsf(d) / width;
      if (edge > 0) add(i, QUAKE_COLOUR, edge * fade);
      // On kenarin hemen ucu beyaza yakin parlar.
      if (edge > 0.7f) add(i, Rgb{255, 220, 170}, (edge - 0.7f) * 2.0f * fade);
    }
  }

  // Dusen suruculer dalgalarin da ustunde.
  if (gameOn) {
    float u, v;
    int team;
    for (int i = 0; i < 8; i++)
      if (game::fallenRider(i, now, u, v, team)) drawFallen(u, v, TEAM[team], now);
  } else if (!off) {
    for (int i = 0; i < courierCount; i++) {
      if (!couriers[i].fallenUntil) continue;
      const Spot sp = couriers[i].trail[0];
      const uint16_t led = sp >= 0 ? sp : nodeLeds[-1 - sp][0];
      drawFallen(ledU(led), ledV(led), TEAM[couriers[i].team], now);
    }
  }
}

#include "led_tests.h"

// --- serial ----------------------------------------------------------------------------

void command(String line) {
  line.trim();
  const int sp = line.indexOf(' ');
  const String cmd = sp < 0 ? line : line.substring(0, sp);
  const String arg = sp < 0 ? "" : line.substring(sp + 1);
  const long value = arg.length() ? arg.toInt() : -1;
  if (cmd == "mod" && arg == "kapali") off = true, serverlink::setOn(false);
  else if (cmd == "mod" && (arg == "yaris" || arg == "serbest")) race = arg == "yaris", off = false, serverlink::setOn(false);
  else if (cmd == "sunucu" && (arg == "ac" || arg == "kapa")) {
    serverlink::setOn(arg == "ac");
    if (arg == "ac") off = false, gameOn = false, test = -1;
  } else if (cmd == "sunucu" && arg.startsWith("yedek")) serverlink::setBackupHost(arg.substring(5));
  else if (cmd == "wifi") {
    // Son bosluktan sonrasi sifre; ad bosluk icerebilir. Yalniz ad: kayitli sifre ya da sifresiz ag.
    const int last = arg.lastIndexOf(' ');
    wifi::join(last < 0 ? arg : arg.substring(0, last), last < 0 ? "" : arg.substring(last + 1));
  }
  else if (cmd == "aglar") {
    wifi::scan();  // sonuc bir sonraki `aglar`da
    Serial.printf("aglar %s\n", wifi::networksJson().c_str());
    return;
  }
  else if (cmd == "unut" && arg.length()) wifi::forget(arg);
  else if (cmd == "kurye" && value >= 1 && value <= MAX_COURIERS) courierCount = value;
  else if (cmd == "hiz" && value >= 10 && value <= 400) speedScale = value / 100.0f;
  else if (cmd == "izle") watching = arg != "kapa";
  else if (cmd == "deprem") startQuake(4, 9, millis());
  else if (cmd == "parlaklik" && value >= 5 && value <= 100) brightness = value / 100.0f;
  else if (cmd == "motor" && (arg == "ac" || arg == "kapa")) shaker::setEnabled(arg == "ac");
  else if (cmd == "motor" && arg == "test") shaker::test(millis(), 3000);
  else if (cmd == "motor" && arg.startsWith("guc ") && arg.substring(4).toInt() >= 20 && arg.substring(4).toInt() <= 100)
    shaker::setPower(arg.substring(4).toInt() / 100.0f);
  else if (cmd == "vurus" && arg == "tara") {
    hits::requestScan();
    return;
  }
  else if (cmd == "vurus") {
    hits::SensorView sv[hits::kSensors];
    float hz;
    hits::sensors(sv, hz);
    for (const auto& v : sv) {
      Serial.printf("0x%02X %s  a %.2f %.2f %.2f g  jiro %.1f %.1f %.1f dps  %.1f C  esik %.3f g  hata %lu\n",
                    v.addr, v.ok ? "var" : "YOK", v.ax, v.ay, v.az, v.gx, v.gy, v.gz, v.tempC, v.threshold,
                    (unsigned long)v.errors);
      Serial.printf("      son 1 sn %%%.0f hatali | cevapsiz %lu, zaman asimi %lu, bozuk bayt %lu, ayar bozulmasi %lu\n",
                    v.badPct, (unsigned long)v.noAnswer, (unsigned long)v.timeouts, (unsigned long)v.garbage,
                    (unsigned long)v.configLost);
    }
    Serial.printf("ornekleme %.0f Hz\n", hz);
    return;
  }
  else if (cmd != "durum") {
    Serial.println("komutlar: mod yaris|serbest|kapali, kurye <1-16>, hiz <10-400>, parlaklik <5-100>, durum, vurus [tara], "
                   "motor ac|kapa|test, motor guc <20-100>, sunucu ac|kapa, sunucu yedek <ip>, wifi <ad> <sifre>, aglar, unut <ad>");
    return;
  }
  {
    char sv[400];
    serverlink::statusJson(sv, sizeof(sv));
    Serial.printf("sunucu %s\nacilis %s\n", sv, bootlog::json().c_str());
  }
  Serial.printf("motorlar %s, guc %%%d | ", shaker::enabled() ? "acik" : "kapali", int(shaker::power() * 100 + 0.5f));
  Serial.printf("mod %s, kurye %d, hiz %d, parlaklik %d | mavi %d  yesil %d  mor %d  sari %d\n",
                race ? "yaris" : "serbest", courierCount, int(speedScale * 100 + 0.5f),
                int(brightness * 100 + 0.5f), score[0], score[1], score[2], score[3]);
}

String input;

// --- Wi-Fi paneli ----------------------------------------------------------------------

constexpr const char* AP_NAME = "CilginKurye-Tahta";
constexpr const char* AP_PASSWORD = "kurye1234";

WebServer server(80);
DNSServer dns;
uint16_t fps = 0, frames = 0;
uint32_t fpsAt = 0;
bool panelOpen = false;  // tahtanin kendi agi acik

void sendStatus() {
  char out[1600];
  char obs[game::kSegments + 1];
  for (int i = 0; i < game::kSegments; i++) obs[i] = '0' + game::obstacles()[i];
  obs[game::kSegments] = 0;
  const int* gs = game::scores();
  char label[128];
  testLabel(label, sizeof(label));
  char sv[400];
  serverlink::statusJson(sv, sizeof(sv));
  snprintf(out, sizeof(out),
           "{\"mod\":\"%s\",\"parlaklik\":%d,\"hiz\":%d,\"kurye\":%d,\"fps\":%u,\"ma\":%u,"
           "\"cihaz\":%u,\"sure\":%lu,\"bellek\":%u,\"bellekEnAz\":%u,\"deprem\":%d,\"puan\":[%d,%d,%d,%d],"
           "\"test\":%d,\"adim\":%d,\"adimSayisi\":%d,\"durdu\":%d,\"zincir\":%d,\"yazi\":\"%s\","
           "\"oyun\":%d,\"faz\":%d,\"kalan\":%d,\"oyunPuan\":[%d,%d,%d,%d],\"engel\":\"%s\","
           "\"motor\":%d,\"motorDon\":%d,\"motorGuc\":%d,\"panelAgi\":%d,\"acilis\":%s,\"sunucu\":%s}",
           off ? "kapali" : serverlink::on() ? "sunucu" : gameOn ? "oyun" : race ? "yaris" : "serbest", int(brightness * 100 + 0.5f),
           int(speedScale * 100 + 0.5f), courierCount, unsigned(fps), unsigned(lastMa),
           unsigned(WiFi.softAPgetStationNum()), (unsigned long)(millis() / 1000), unsigned(ESP.getFreeHeap()), unsigned(ESP.getMinFreeHeap()), quake.on ? 1 : 0,
           score[0], score[1], score[2], score[3], test, testStep,
           test < 0 ? 0 : TEST_STEPS[test], testPaused ? 1 : 0, int(probeChain), label,
           gameOn ? 1 : 0, int(game::phase()), game::timeLeft(), gs[0], gs[1], gs[2], gs[3], obs,
           shaker::enabled() ? 1 : 0, shaker::running() ? 1 : 0, int(shaker::power() * 100 + 0.5f), panelOpen ? 1 : 0,
           bootlog::json().c_str(), sv);
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", out);
}

void startRace(uint32_t now) {
  for (int& v : score) v = 0;
  for (Closed& c : closed) c.active = false;
  for (Ring& r : rings) r.active = false;
  waveTeam = -1;
  roundStart = now;
  nextClosure = now + 4000;
  for (int t = 0; t < 4; t++) newParcel(t, now, 1000 + 400 * t);
}

void handleTest() {
  if (server.hasArg("sec")) {
    const long t = server.arg("sec").toInt();
    if (t >= 0 && t < TEST_COUNT) {
      stopQuake();
      testStart(t);
    }
  } else if (server.hasArg("kapat")) {
    test = -1;
  } else if (test >= 0) {
    if (server.hasArg("ileri") || server.hasArg("geri")) {
      testPaused = true;
      testGo(testStep + (server.hasArg("ileri") ? 1 : -1));
    }
    if (server.hasArg("oynat")) {
      testPaused = !testPaused;
      testChanged = millis();
    }
    if (server.hasArg("adim")) {
      testPaused = true;
      testGo(constrain(server.arg("adim").toInt(), 0L, long(TEST_STEPS[test]) - 1));
    }
    if (server.hasArg("zincir")) probeChain = server.arg("zincir").toInt() ? 1 : 0;
  }
  sendStatus();
}

void handleGame() {
  const uint32_t now = millis();
  // Engel koymak ya da temizlemek mod degistirmez; digerleri oyun modunu acar.
  if (server.hasArg("engel")) {
    game::setObstacle(server.arg("engel").toInt(), server.arg("tur").toInt());
  } else if (server.hasArg("temizle")) {
    game::clearObstacles();
  } else if (server.args() > 0) {
    test = -1;
    off = false;
    serverlink::setOn(false);
    if (!gameOn) {
      gameOn = true;
      stopQuake();
      game::setPhase(game::Lobby, now);
    }
    if (server.hasArg("faz"))
      game::setPhase(game::Phase(constrain(server.arg("faz").toInt(), 0L, 5L)), now);
    if (server.hasArg("kazanan")) game::finish(server.arg("kazanan").toInt(), now);
    if (server.hasArg("benibul")) game::findMe(now);
    if (server.hasArg("dusur")) game::knockDown(now);
  }
  sendStatus();
}

void handleQuake() {
  if (server.hasArg("dur")) {
    stopQuake();
    game::stopQuake();
  } else if (server.hasArg("bolge")) {
    test = -1;
    // Deprem surerken gelen ikinci istek yok sayilir (M1-4 ile ayni).
    if (!quake.on) {
      startQuake(constrain(server.arg("bolge").toInt(), 0L, 8L),
                 constrain(server.arg("guc").toInt(), 1L, 10L), millis());
      if (gameOn) game::quake(quake.u, quake.v, quake.radius, quake.start, QUAKE_MS);
    }
  }
  sendStatus();
}

void handleSetting() {
  const String mode = server.arg("mod");
  if (mode.length()) {
    test = -1;
    gameOn = false;
    serverlink::setOn(mode == "sunucu");
  }
  if (mode == "kapali") {
    off = true;
  } else if (mode == "sunucu") {
    off = false;
  } else if (mode == "serbest" || mode == "yaris") {
    off = false;
    const bool wanted = mode == "yaris";
    if (wanted && !race) startRace(millis());
    if (!wanted) {
      for (Ring& r : rings) r.active = false;
      waveTeam = -1;
    }
    race = wanted;
  }
  if (server.hasArg("motor")) shaker::setEnabled(server.arg("motor").toInt() != 0);
  if (server.hasArg("motorGuc")) shaker::setPower(server.arg("motorGuc").toInt() / 100.0f);
  if (server.hasArg("motorTest")) shaker::test(millis(), server.arg("motorTest").toInt() ? 3000 : 0);
  if (server.hasArg("parlaklik")) brightness = constrain(server.arg("parlaklik").toInt(), 5L, 100L) / 100.0f;
  if (server.hasArg("hiz")) speedScale = constrain(server.arg("hiz").toInt(), 10L, 400L) / 100.0f;
  if (server.hasArg("kurye")) courierCount = constrain(server.arg("kurye").toInt(), 1L, long(MAX_COURIERS));
  sendStatus();
}

// --- vurus sensorleri ------------------------------------------------------------------

bool quakeOnHit = false;  // vurusta LED depremi baslat

void handleHits() {
  if (server.hasArg("hass")) hits::setSensitivity(server.arg("hass").toFloat());
  if (server.hasArg("min")) hits::setMinG(server.arg("min").toFloat());
  if (server.hasArg("takas")) hits::setSwap(server.arg("takas").toInt() != 0);
  if (server.hasArg("hedef")) hits::setTarget(server.arg("hedef").toInt());
  if (server.hasArg("sil")) hits::clearTarget(server.arg("sil").toInt());
  if (server.hasArg("deprem")) quakeOnHit = server.arg("deprem").toInt() != 0;

  hits::SensorView sv[hits::kSensors];
  float hz;
  hits::sensors(sv, hz);
  hits::Hit h[hits::kHistory];
  const int n = hits::history(h);
  uint8_t counts[hits::kTargets];
  hits::targetCounts(counts);
  const hits::Settings cfg = hits::settings();
  const uint32_t now = millis();

  static char out[3000];
  int len = snprintf(out, sizeof(out), "{\"hz\":%.0f,\"hass\":%.1f,\"min\":%.3f,\"takas\":%d,\"deprem\":%d,"
                     "\"hedef\":%d,\"sus\":%d,\"motor\":%d,\"kal\":[", hz, cfg.sensitivity, cfg.minG, cfg.swap ? 1 : 0,
                     quakeOnHit ? 1 : 0, hits::target(), hits::muted() ? 1 : 0, shaker::running() ? 1 : 0);
  for (int t = 0; t < hits::kTargets; t++) len += snprintf(out + len, sizeof(out) - len, "%s%u", t ? "," : "", counts[t]);
  len += snprintf(out + len, sizeof(out) - len, "],\"s\":[");
  for (int i = 0; i < hits::kSensors; i++) {
    const auto& v = sv[i];
    len += snprintf(out + len, sizeof(out) - len,
                    "%s{\"ok\":%d,\"adr\":%u,\"id\":%u,\"a\":[%.3f,%.3f,%.3f],\"g\":[%.2f,%.2f,%.2f],"
                    "\"t\":%.1f,\"sev\":%.4f,\"esik\":%.4f,\"hata\":%lu}",
                    i ? "," : "", v.ok ? 1 : 0, v.addr, v.whoAmI, v.ax, v.ay, v.az, v.gx, v.gy, v.gz, v.tempC,
                    v.level, v.threshold, (unsigned long)v.errors);
  }
  len += snprintf(out + len, sizeof(out) - len, "],\"v\":[");
  for (int k = 0; k < n && len < int(sizeof(out)) - 400; k++) {
    const auto& x = h[k];
    len += snprintf(out + len, sizeof(out) - len,
                    "%s{\"id\":%lu,\"once\":%lu,\"guc\":%.1f,\"u\":%.3f,\"v\":%.3f,\"bolge\":%d,"
                    "\"kal\":%d,\"guven\":%.2f,\"tepe\":[%.3f,%.3f],\"enerji\":[%.4f,%.4f],"
                    "\"egim\":[[%.3f,%.3f,%.3f],[%.3f,%.3f,%.3f]],\"varis\":[%.0f,%.0f]}",
                    k ? "," : "", (unsigned long)x.id, (unsigned long)(now - x.ms), x.strength, x.u, x.v, x.zone,
                    x.calibrated ? 1 : 0, x.confidence, x.peak[0], x.peak[1], x.energy[0], x.energy[1],
                    x.tilt[0][0], x.tilt[0][1], x.tilt[0][2], x.tilt[1][0], x.tilt[1][1], x.tilt[1][2],
                    x.onsetMs[0], x.onsetMs[1]);
  }
  snprintf(out + len, sizeof(out) - len, "]}");
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", out);
}

/** Sunucu ayarlari: ac=0|1, ssid + sifre (o aga baglanir), unut=<ad>, yedek. */
void handleServer() {
  if (server.hasArg("ssid")) wifi::join(server.arg("ssid"), server.arg("sifre"));
  if (server.hasArg("unut")) wifi::forget(server.arg("unut"));
  if (server.hasArg("yedek")) serverlink::setBackupHost(server.arg("yedek"));
  if (server.hasArg("ac")) {
    const bool v = server.arg("ac").toInt() != 0;
    serverlink::setOn(v);
    if (v) test = -1, off = false, gameOn = false;
  }
  sendStatus();
}

/** Gorunen ve hatirlanan Wi-Fi aglari; tara=1 yeni tarama baslatir. */
void handleNetworks() {
  if (server.hasArg("tara")) wifi::scan();
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", wifi::networksJson());
}

void checkHits(uint32_t now) {
  hits::Hit h;
  if (!hits::takeNew(h)) return;
  Serial.printf("vurus #%lu: guc %.1f, yer %.0f x %.0f cm (bolge %d, %s, guven %.2f), tepe %.2f / %.2f g\n",
                (unsigned long)h.id, h.strength, h.u * hits::kBoardCm, h.v * hits::kBoardCm, h.zone,
                h.calibrated ? "kalibrasyon" : "kosegen", h.confidence, h.peak[0], h.peak[1]);
  // Sunucu modunda vurus sunucuya gider; deprem sunucunun durumuyla LED'e gelir.
  if (serverlink::on()) {
    Serial.println(serverlink::sendHit(h) ? "  -> sunucuya gonderildi" : "  -> sunucu bagli degil");
    return;
  }
  if (!quakeOnHit || quake.on || test >= 0) return;
  const int mag = constrain(int(lroundf(h.strength)), 1, 10);
  startQuakeAt(h.u, h.v, mag, now);
  if (gameOn) game::quake(quake.u, quake.v, quake.radius, quake.start, QUAKE_MS);
}

/** Tahta ile hotspot ayni odada: tam guc (19,5 dBm) gerekmez, kisik gucte ani akim daha az. */
void quietRadio() {
  WiFi.setTxPower(WIFI_POWER_13dBm);
  WiFi.setSleep(false);  // panel agi kapaninca kart uyuklamasin: LED'ler gecikirdi
}

void openPanelNet() {
  panelOpen = WiFi.softAP(AP_NAME, AP_PASSWORD);
  quietRadio();
  dns.start(53, "*", WiFi.softAPIP());
  Serial.printf("Wi-Fi agi %s: %s (sifre %s)  panel: http://%s\n", panelOpen ? "acildi" : "ACILAMADI", AP_NAME,
                AP_PASSWORD, WiFi.softAPIP().toString().c_str());
}

void closePanelNet() {
  dns.stop();
  WiFi.softAPdisconnect(true);  // yalniz panel agi; oyun agi bagli kalir
  quietRadio();
  panelOpen = false;
  Serial.printf("panel agi kapandi (oyun suruyor)  panel: http://%s\n", WiFi.localIP().toString().c_str());
}

/** Panel agini oyun sirasinda kapatir, sunucu gidince geri acar. */
void keepPanelNet(uint32_t now) {
  static panelnet::Gate gate;
  const bool want = gate.step(now, serverlink::found(), panelOpen ? WiFi.softAPgetStationNum() : 0);
  if (want == panelOpen) return;
  static uint32_t triedAt = 0;
  if (triedAt && now - triedAt < 5000) return;  // acilamadiysa her turda deneme
  triedAt = now;
  want ? openPanelNet() : closePanelNet();
}

void startPanel() {
  WiFi.mode(WIFI_AP);
  openPanelNet();
  server.on("/", [] { server.send_P(200, "text/html; charset=utf-8", PANEL_PAGE); });
  server.on("/durum", sendStatus);
  server.on("/ayar", handleSetting);
  server.on("/deprem", handleQuake);
  server.on("/test", handleTest);
  server.on("/oyun", handleGame);
  server.on("/vurus", handleHits);
  server.on("/sunucu", handleServer);
  server.on("/aglar", handleNetworks);
  // Telefon aga baglaninca internet var mi diye bir adres sorar. Her adres tahtanin kendisidir ve
  // panele yonlendirilir: telefon paneli kendiliginden acar.
  server.onNotFound([] {
    server.sendHeader("Location", "http://" + (panelOpen ? WiFi.softAPIP() : WiFi.localIP()).toString() + "/");
    server.send(302, "text/plain", "");
  });
  server.begin();
}

/** Ana dongu bu kadar takilirsa kart kendini yeniden baslatir. Yavas bir panel istegi ~10 sn surebilir. */
constexpr uint32_t STUCK_MS = 15000;

void guardLoop() {
  const esp_task_wdt_config_t cfg = {STUCK_MS, 1 << 0, true};
  if (esp_task_wdt_reconfigure(&cfg) == ESP_OK) enableLoopWDT();
}

}  // namespace

void setup() {
  shaker::begin();  // once: motor pinleri hemen asagi
  Serial.begin(115200);
  bootlog::begin();
  for (auto& h : hw)
    if (!h.begin()) Serial.println("LED cikisi KURULAMADI");
  buildGraph();
  const uint32_t now = millis();
  for (int t = 0; t < 4; t++) newParcel(t, now, 1000 + 400 * t);
  startCouriers();
  roundStart = now;
  nextClosure = now + 4000;
  int crossings = 0;
  for (int n = 0; n < NODES; n++) crossings += nodeLedCount[n] > 0;
  Serial.printf("kurye simulasyonu: %d LED, %d yol, %d kavsak. Mod: serbest (sakin).\n", kLedCount,
                kSegmentCount, crossings);
  hits::begin();
  startPanel();
  serverlink::begin();
  wifi::begin();  // panel agi acildiktan sonra: hatirlanan aga da baglanir (AP + STA)
  quietRadio();
  guardLoop();
}

void loop() {
  static uint32_t last = millis();
  // Once panel istekleri: bir istek deprem ya da oyun baslatirsa baslangic zamani "now"dan
  // sonra olmamali, yoksa isaretsiz fark tasar ve olay ilk karede bitmis sayilir.
  server.handleClient();
  const uint32_t now = millis();
  checkHits(now);
  hits::service();
  serverlink::poll(now, fps, lastMa);
  keepPanelNet(now);
  const float dt = min(0.1f, (now - last) / 1000.0f);
  last = now;
  updateQuake(now);
  // Motorlar: yalniz anahtar aciksa ve deprem surerken. Titresim ve 1 sn sonrasi vurus aranmaz,
  // yoksa motorlarin salladigi tahta kendi kendine yeni deprem baslatir.
  const bool shaking = quake.on && test < 0;
  shaker::update(now, shaking, now - quake.start, QUAKE_MS, quake.mag);
  if ((shaking && shaker::enabled()) || shaker::running()) hits::mute(now + 1000);
  finished = false;
  if (test >= 0) {
    drawTest(now);
  } else if (off) {
    memset(frame, 0, sizeof(frame));  // sonukken yalniz deprem gorunur
  } else if (serverlink::on()) {
    static uint8_t rgb[kLedCount * 3];
    serverlink::render(now, rgb, outBrightness(), MAX_MA);
    finished = true;
    for (uint16_t i = 0; i < kLedCount; i++) frame[i] = {rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]};
  } else if (gameOn) {
    static uint8_t rgb[kLedCount * 3];
    game::render(now, rgb, brightness, speedScale / 0.5f);  // %50 hiz = oyunun normal hizi
    for (uint16_t i = 0; i < kLedCount; i++) frame[i] = {rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]};
  } else {
    updateWorld(now);
    for (int i = 0; i < courierCount; i++) move(couriers[i], dt, now);
    draw(now);
  }
  if (test < 0) drawQuake(now);
  show();
  frames++;
  if (now - fpsAt >= 1000) {
    fps = frames * 1000UL / (now - fpsAt);
    frames = 0;
    fpsAt = now;
  }
  delay(2);  // Wi-Fi islerine zaman birak
  while (Serial.available() > 0) {
    const char ch = Serial.read();
    if (ch == '\n') {
      command(input);
      input = "";
    } else if (ch != '\r' && input.length() < 100) {
      input += ch;
    }
  }
}
