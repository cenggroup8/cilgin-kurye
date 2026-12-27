// The end of a game: only the colour of the winner is lit, and everything else is dark (drawEnd, src/boost.h).
#include <algorithm>
#include <cstdio>

#include "../src/boost.h"

using namespace led;

static int checks = 0, failed = 0;
#define CHECK(ok) (checks++, (ok) ? void() : (failed++, void(std::printf("FAILED line %d: %s\n", __LINE__, #ok))))

/** Whether the light of an LED is the colour of this team: the strong channels on, the missing ones off. */
static bool isColour(const uint8_t* o, int team) {
  const Rgb c = kTeamColours[team];
  const uint8_t want[3] = {c.r, c.g, c.b};
  const int top = std::max({want[0], want[1], want[2]});
  for (int k = 0; k < 3; k++) {
    if (want[k] >= top / 2 && o[k] == 0) return false;
    if (want[k] == 0 && o[k] != 0) return false;
  }
  return true;
}

int main() {
  boardlink::BoardState s;
  s.phase = 4;
  // What the game left on the roads is not a part of the end.
  for (int seg = 0; seg < 20; seg++) s.obstacles.push_back({uint8_t(seg), uint8_t(1 + seg % 4)});

  for (int mask = 1; mask < 16; mask++) {  // one winner, and every draw
    for (float bright : {0.1f, 0.3f, 0.5f, 1.0f}) {
      BoardRenderer r;
      Frame f;
      r.onState(s, 1000);
      r.setWinners(uint8_t(mask));
      static uint8_t rgb[kLedCount * 3];
      float level = 1.0f;
      int wrong = 0, fewest = kLedCount, most = 0;
      for (uint32_t now = 1000; now < 8000; now += 100) {
        r.draw(f, now, boardlink::BoardConfig{}, boardlink::LinkState::Connected);
        boost::finish(r, f, bright, 8000, level, rgb);
        int lit = 0;
        for (uint16_t i = 0; i < kLedCount; i++) {
          const uint8_t* o = rgb + i * 3;
          if (!o[0] && !o[1] && !o[2]) continue;
          lit++;
          bool ok = false;
          for (int t = 0; t < 4; t++) ok |= (mask >> t & 1) && isColour(o, t);
          if (!ok) wrong++;
        }
        fewest = std::min(fewest, lit);
        most = std::max(most, lit);
      }
      CHECK(wrong == 0);
      CHECK(fewest > kLedCount / 5);  // the pieces that run: 4 to 6 LEDs of a road of 14 to 17
      CHECK(most < kLedCount / 2);    // and the dark between them
    }
  }
  // A dim yellow keeps its green (it was red).
  const uint8_t dimYellow[3] = {25, 18, 0};
  CHECK(boost::keepsOn(dimYellow, 0) && boost::keepsOn(dimYellow, 1) && !boost::keepsOn(dimYellow, 2));
  std::printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
