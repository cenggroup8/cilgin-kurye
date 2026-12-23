// M6-3 demo on the PC: what goes in and what comes out of the LED map, the post processing,
// the output stage and the USB console, with fake input in place of M6-1, M6-4 and the
// strips. `make demo` (in this folder).
#include <cstdio>
#include <string>
#include <vector>

#include "../../src/led/led_map.h"
#include "../../src/led/output_stage.h"
#include "../../src/led/post_process.h"
#include "../../src/sys/board_console.h"
#include "../../src/sys/settings.h"

using namespace led;

static int failed = 0;

static void show(bool ok, const std::string& input, const std::string& output) {
  if (!ok) failed++;
  std::printf("%s INPUT  %s\n  OUTPUT %s\n", ok ? "+" : "x", input.c_str(), output.c_str());
}

static std::string rgb(Rgb c) {
  char s[32];
  std::snprintf(s, sizeof s, "(%d, %d, %d)", c.r, c.g, c.b);
  return s;
}

static std::string where(uint16_t led) {
  if (led == kNoLed) return "no LED";
  const auto& l = mapdata::kLeds[led];
  char s[96];
  std::snprintf(s, sizeof s, "LED %u = chain %c index %u (GPIO%d), board place u %.3f v %.3f", led,
                l.chain ? 'B' : 'A', l.index, l.chain ? kPinChainB : kPinChainA, ledU(led), ledV(led));
  return s;
}

/** Stands in for the strips: keeps what each chain would get. */
class FakeStrips : public StripOutput {
 public:
  std::vector<std::vector<Rgb>> chains;
  bool begin() override { return true; }
  void show(const Rgb* const* c, const uint16_t* counts, uint8_t n) override {
    chains.assign(n, {});
    for (uint8_t i = 0; i < n; i++) chains[i].assign(c[i], c[i] + counts[i]);
  }
};

int main() {
  std::printf("M6-3 demo: %u LEDs, chain A %u, chain B %u, %u roads\n\n", kLedCount, mapdata::kChainLeds[0],
              mapdata::kChainLeds[1], mapdata::kSegmentCount);

  std::printf("1. LED map: a place in the game -> the LED on the board\n");
  {
    const uint16_t a = ledOnSegment(0, 0.5f);
    show(ledSegment(a) == 0, "road 0 (h_0_0), t = 0.5 (middle)", where(a));
    const uint16_t b = ledOnSegment(45, 0.0f);
    show(ledSegment(b) == 45, "road 45 (v_2_3), t = 0 (north end)", where(b));
    const uint16_t c = nearestRoadLed(0.5f, 0.42f);
    show(c != kNoLed, "board place u 0.5, v 0.42 (a rider between two roads)", where(c) + ", road " +
                                                                                std::to_string(ledSegment(c)));
    uint16_t store[4];
    const uint8_t n = storeLeds(0, store, 4);
    show(n == 2, "store of team 0 (blue, north-west)", std::to_string(n) + " LEDs: " + where(store[0]));
    show(ledOnSegment(60, 0.5f) == kNoLed, "road 60 (does not exist)", "kNoLed, nothing is drawn");
  }

  std::printf("\n2. Post processing: colour of the game -> what goes to the LED\n");
  {
    PostProcessor post;
    Rgb in[1] = {{255, 128, 0}}, out[1];
    post.setConfig(1.0f, 20000);
    post.process(in, out, 1);
    show(true, "orange " + rgb(in[0]) + ", brightness 1", rgb(out[0]) + " (gamma 2.2: half green looks half as bright)");
    post.setConfig(0.5f, 20000);
    post.process(in, out, 1);
    show(true, "the same, brightness 0.5", rgb(out[0]));

    std::vector<Rgb> white(kLedCount, Rgb{255, 255, 255}), sent(kLedCount);
    post.setConfig(1.0f, 4000);
    const PostResult r = post.process(white.data(), sent.data(), kLedCount);
    char s[160];
    std::snprintf(s, sizeof s, "estimate %u mA before, %u mA after the limit, every LED %s (scale %.3f)", r.maBefore,
                  r.maEst, rgb(sent[0]).c_str(), r.powerScale);
    show(r.limited && r.maEst <= 4000, "every LED full white, max_ma 4000", s);
    post.setConfig(1.0f, 500);
    const PostResult dark = post.process(white.data(), sent.data(), kLedCount);
    show(dark.powerScale == 0.0f, "every LED full white, max_ma 500 (less than the idle current)",
         "all LEDs off, estimate " + std::to_string(dark.maEst) + " mA (1 mA per LED that is off)");
  }

  std::printf("\n3. Output stage: one frame -> the two chains on GPIO%d and GPIO%d\n", kPinChainA, kPinChainB);
  {
    FakeStrips strips;
    OutputStage stage(strips);
    stage.begin();
    stage.setConfig(1.0f, 8000);
    Frame frame;
    frame.fill(Rgb{0, 0, 0});
    const uint16_t a = ledOnSegment(0, 0.5f), b = ledOnSegment(45, 0.5f);
    frame[a] = Rgb{255, 0, 0};
    frame[b] = Rgb{0, 0, 255};
    for (uint32_t t = 0; t <= 3000; t += 16) stage.send(frame, t);
    const auto& la = mapdata::kLeds[a];
    const auto& lb = mapdata::kLeds[b];
    char s[200];
    std::snprintf(s, sizeof s, "chain A %zu LEDs, its LED %u red %s; chain B %zu LEDs, its LED %u blue %s; %u fps, %u mA",
                  strips.chains[0].size(), la.index, rgb(strips.chains[la.chain][la.index]).c_str(), strips.chains[1].size(),
                  lb.index, rgb(strips.chains[lb.chain][lb.index]).c_str(), stage.fps(), stage.maEst());
    show(strips.chains[la.chain][la.index].r == 255 && strips.chains[lb.chain][lb.index].b == 255,
         "road 0 red and road 45 blue, 60 frames per second for 3 s", s);
  }

  std::printf("\n4. USB console: a typed line -> the answer and what the board does\n");
  {
    sys::MemoryStore flash;
    sys::SettingsConsole settings(flash, sys::Settings{"game-wifi", "password1", "192.168.1.10", {}});
    FakeStrips strips;
    OutputStage stage(strips);
    stage.begin();
    sys::BoardConsole console(settings, stage);
    for (const char* line : {"set wifi_ssid Lab Wi-Fi", "set wifi_pass short", "save", "test segment 12",
                             "test segment 60", "test off", "show"}) {
      std::string answer = console.handle(line, 0);
      for (char& ch : answer)
        if (ch == '\n') ch = ';';
      const bool error = answer.rfind("error", 0) == 0;
      const bool expected = std::string(line) == "set wifi_pass short" || std::string(line) == "test segment 60";
      show(error == expected, std::string("`") + line + "`", answer);
    }
  }

  std::printf("\n%s\n", failed ? "Some steps did not give the expected output." : "All steps gave the expected output.");
  return failed ? 1 : 0;
}
