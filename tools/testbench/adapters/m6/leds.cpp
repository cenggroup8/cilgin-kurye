// M6-3 for the bench (Muhib): the real LED part of the board program
// (M6-led-board/firmware/src/led: LED map, post processing, power limit, test patterns,
// output stage) on the PC, with a fake strip driver that keeps the frame.
// M6-4 (motion and effects) is not used: this program draws a simple game frame in its
// place (roads, team stores, motorcycles with a tail, one heavy traffic road, a blinking
// delivery point), with the colours of the board emulator (tools/emulators).
//
// Runs in real time at 60 frames per second until "quit" on the standard input.
//
// Params (BENCH_<NAME>):  BOARD_BRIGHTNESS (0.5), BOARD_MAX_MA (2000)   as in the config (M1-5 names)
//                         PATTERN (game: game | white | pieces | chase), PLAYERS (4), HEAVY_SEG (12)
// Lines on the input:     board.brightness <0.1-1> · board.max_ma <mA> · pattern <name> · quit
// Output:                 @metric ma_before / ma_est / set_max_ma (mA), power_scale, fps
//                         JSON events view.led_map (place of every LED, once) and view.leds (colours, 5 a second)
#include <algorithm>
#include <cmath>
#include <sstream>
#include <string>

#include "../../../../M6-led-board/firmware/src/led/led_map.h"
#include "../../../../M6-led-board/firmware/src/led/output_stage.h"
#include "../../../../M6-led-board/firmware/src/led/post_process.h"
#include "../../../../M6-led-board/firmware/src/led/test_pattern.h"
#include "bench_out.h"

using namespace led;

namespace {

constexpr double kFps = 60.0;
const Rgb kTones[8] = {{80, 160, 255}, {0, 60, 220}, {90, 255, 90}, {0, 150, 40},
                       {200, 110, 255}, {110, 0, 200}, {255, 230, 80}, {210, 140, 0}};
const Rgb kRoad{70, 70, 80}, kRed{255, 20, 20};

struct FakeStrips : StripOutput {
  bool begin() override { return true; }
  void show(const Rgb* const*, const uint16_t*, uint8_t) override { frames++; }
  uint32_t frames = 0;
};

Rgb dim(Rgb c, float k) { return {uint8_t(c.r * k), uint8_t(c.g * k), uint8_t(c.b * k)}; }

/** The game frame in place of M6-4. */
void drawGame(Frame& f, double t, int players, int heavySeg) {
  for (uint16_t i = 0; i < kLedCount; i++) f[i] = ledSegment(i) >= 0 ? kRoad : Rgb{};
  for (uint8_t team = 0; team < 4; team++) {
    uint16_t leds[4];
    uint8_t n = storeLeds(team, leds, 4);
    for (uint8_t k = 0; k < n; k++) f[leds[k]] = kTones[2 * team];
  }
  for (uint16_t i = 0; i < kLedCount; i++)
    if (ledSegment(i) == heavySeg) f[i] = kRed;
  if (std::fmod(t * 1.5, 1.0) < 0.5) {  // a delivery point of player 0 blinks
    uint16_t d = ledOnSegment(40, 0.5f);
    if (d != kNoLed) f[d] = kTones[0];
  }
  for (int p = 0; p < players; p++) {
    // Player p drives east along one row of roads (5 segments), then starts again.
    int row = (2 * p + 1) % 6;
    double s = std::fmod(t * 0.4 + 0.7 * p, 5.0);
    int seg = 5 * row + int(s);
    float at = float(s - int(s));
    for (int k = 2; k >= 0; k--) {
      float tt = at - 0.12f * k;
      if (tt < 0) continue;
      uint16_t i = ledOnSegment(uint8_t(seg), tt);
      if (i != kNoLed) f[i] = k == 0 ? kTones[p % 8] : dim(kTones[p % 8], 0.35f / k);
    }
  }
}

std::string hex(const Frame& f) {
  static const char* d = "0123456789abcdef";
  std::string s;
  s.reserve(kLedCount * 6);
  for (const Rgb& c : f)
    for (uint8_t v : {c.r, c.g, c.b}) s += d[v >> 4], s += d[v & 15];
  return s;
}

bool patternByName(const std::string& n, Pattern& p) {
  if (n == "game") return (p = Pattern::None), true;
  return patternFromName(n.c_str(), p);
}

}  // namespace

int main() {
  float bright = float(bench::param("BENCH_BOARD_BRIGHTNESS", 0.5));
  double maxMa = bench::param("BENCH_BOARD_MAX_MA", 2000);
  std::string patternName = bench::paramText("BENCH_PATTERN", "game");
  int players = std::max(0, std::min(8, int(bench::param("BENCH_PLAYERS", 4))));
  int heavySeg = int(bench::param("BENCH_HEAVY_SEG", 12));

  FakeStrips strips;
  OutputStage stage(strips);
  stage.begin();
  stage.setConfig(bright, uint16_t(std::min(65535.0, maxMa)));
  bench::Input input;
  bench::Clock clock;
  Pattern pattern = Pattern::None;
  if (!patternByName(patternName, pattern)) patternName = "game";
  stage.setPattern(pattern, 0);

  // The place of every LED, once, for the board view of the page.
  {
    std::string u, v;
    for (uint16_t i = 0; i < kLedCount; i++) {
      u += (i ? "," : "") + std::to_string(int(std::lround(ledU(i) * 1000)));
      v += (i ? "," : "") + std::to_string(int(std::lround(ledV(i) * 1000)));
    }
    bench::line("{\"kind\":\"event\",\"name\":\"view.led_map\",\"data\":{\"leds\":%u,\"chains\":[%u,%u],\"u\":[%s],\"v\":[%s]}}", kLedCount,
                mapdata::kChainLeds[0], mapdata::kChainLeds[1], u.c_str(), v.c_str());
  }
  bench::line("M6-3 LED part: %u LEDs (city plan %s), brightness %.2f, power limit %.0f mA, pattern %s", kLedCount, mapdata::kPlanVersion, bright, maxMa,
              patternName.c_str());
  bench::line("@event config bright=%.2f max_ma=%.0f", bright, maxMa);
  bench::line("@event pattern name=%s", patternName.c_str());

  const PowerModel model;
  const double idleMa = kLedCount * model.idleMa;
  Frame mixed{};
  uint32_t frames = 0, overLimit = 0, limitedNeedless = 0, sameFactorBad = 0, sameFactorChecked = 0;
  uint32_t highestBefore = 0, highestSent = 0, whiteBefore = 0, whiteSent = 0;
  std::string overDetail;
  double nextOut = 0.25, nextLeds = 0.2;
  bool quit = false;
  while (!quit) {
    std::string cmd;
    while (input.next(cmd)) {
      std::istringstream in(cmd);
      std::string w;
      in >> w;
      uint32_t ms = uint32_t(clock.now() * 1000);
      if (w == "quit") quit = true;
      else if (w == "board.brightness" || w == "board.max_ma") {
        double x = 0;
        if (!(in >> x)) continue;
        if (w == "board.brightness") bright = float(x);
        else maxMa = x;
        stage.setConfig(bright, uint16_t(std::min(65535.0, maxMa)));
        bench::line("@event config bright=%.2f max_ma=%.0f", bright, maxMa);
      } else if (w == "pattern") {
        std::string n;
        in >> n;
        Pattern p;
        if (patternByName(n, p)) {
          pattern = p;
          patternName = n;
          stage.setPattern(p, ms);
          bench::line("@event pattern name=%s", n.c_str());
        } else bench::line("unknown pattern %s (game, white, pieces, chase)", n.c_str());
      }
    }
    if (quit) break;

    double t = clock.now();
    uint32_t ms = uint32_t(t * 1000);
    drawGame(mixed, t, players, heavySeg);
    const PostResult r = stage.send(mixed, ms);
    frames++;
    highestBefore = std::max(highestBefore, r.maBefore);
    highestSent = std::max(highestSent, r.maEst);
    if (pattern == Pattern::White) whiteBefore = std::max(whiteBefore, r.maBefore), whiteSent = std::max(whiteSent, r.maEst);
    // The limit, or the idle current when the limit is below it (the LEDs take that even when off).
    double allowed = std::max(maxMa, idleMa);
    if (r.maEst > allowed) {
      overLimit++;
      overDetail = bench::fmt("%u mA sent with a limit of %.0f mA", r.maEst, maxMa);
    }
    if (r.limited && r.maBefore <= maxMa) limitedNeedless++;
    // Every LED dimmed by the same factor: sent = gamma(in) × brightness × power scale (±1).
    if (r.limited && frames % 10 == 0 && pattern == Pattern::None) {
      sameFactorChecked++;
      const Frame& sent = stage.lastSent();
      for (uint16_t i = 0; i < kLedCount; i++) {
        const uint8_t in[3] = {mixed[i].r, mixed[i].g, mixed[i].b};
        const uint8_t out[3] = {sent[i].r, sent[i].g, sent[i].b};
        for (int c = 0; c < 3; c++) {
          long want = std::lround(gamma8(in[c]) * std::min(1.0f, std::max(0.1f, bright)) * r.powerScale);
          if (std::labs(want - long(out[c])) > 1) sameFactorBad++;
        }
      }
    }
    if (t >= nextOut) {
      nextOut += 0.25;
      bench::metric("ma_before", r.maBefore, "mA");
      bench::metric("ma_est", r.maEst, "mA");
      bench::metric("set_max_ma", maxMa, "mA");
      bench::metric("power_scale", r.powerScale, "x");
      stage.errors(ms);
      bench::metric("fps", stage.fps(), "fps");
    }
    if (t >= nextLeds) {
      nextLeds += 0.2;
      bench::line("{\"kind\":\"event\",\"name\":\"view.leds\",\"data\":{\"rgb\":\"%s\",\"ma\":%u}}", hex(stage.lastSent()).c_str(), r.maEst);
    }
    clock.until(frames / kFps);
  }

  // ---- the last checks ----
  int segOk = 0;
  for (int seg = 0; seg < mapdata::kSegmentCount; seg++) {
    uint16_t a = ledOnSegment(uint8_t(seg), 0.02f), m = ledOnSegment(uint8_t(seg), 0.5f), b = ledOnSegment(uint8_t(seg), 0.98f);
    if (a == kNoLed || m == kNoLed || b == kNoLed || a == b) continue;
    if (ledSegment(a) != seg || ledSegment(m) != seg || ledSegment(b) != seg) continue;
    auto d = [](uint16_t x, uint16_t y) { return std::hypot(ledU(x) - ledU(y), ledV(x) - ledV(y)); };
    if (std::fabs(d(a, m) + d(m, b) - d(a, b)) < 0.01) segOk++;  // m lies between a and b, on a line
  }
  bench::check("LED map: 788 LEDs in two chains", kLedCount == 788 && chainStart(1) == mapdata::kChainLeds[0],
               bench::fmt("%u LEDs, chains %u + %u", kLedCount, mapdata::kChainLeds[0], mapdata::kChainLeds[1]));
  bench::check("every road segment has its LEDs in order", segOk == mapdata::kSegmentCount, bench::fmt("%d of %d segments", segOk, mapdata::kSegmentCount));
  std::string note = maxMa < idleMa ? bench::fmt(" (the limit is below the %.0f mA the LEDs take when off)", idleMa) : "";
  bench::check("current stays under max_ma", overLimit == 0,
               overLimit ? bench::fmt("%u frames over, last: %s", overLimit, overDetail.c_str())
                         : bench::fmt("%u frames, highest %u mA before the limit, %u mA sent, limit %.0f mA%s", frames, highestBefore, highestSent, maxMa, note.c_str()));
  bench::check("power limit only when needed", limitedNeedless == 0, bench::fmt("%u frames dimmed below the limit", limitedNeedless));
  if (sameFactorChecked)
    bench::check("every LED is dimmed by the same factor", sameFactorBad == 0, bench::fmt("%u dimmed frames looked at, %u colour values off by more than 1", sameFactorChecked, sameFactorBad));
  if (whiteBefore)
    bench::check("white pattern: the limit keeps the current down", whiteSent <= std::max(maxMa, idleMa),
                 bench::fmt("all white would take %u mA, %u mA sent", whiteBefore, whiteSent));
  bench::line("%u frames in %.1f s, %u sent to the fake strips", frames, clock.now(), strips.frames);
  return 0;
}
