// The start of the vibration motors: rocked back and forth, then forward (src/motor_kick.h).
#include <cstdio>
#include <vector>

#include "../src/motor_kick.h"

using namespace shaker;

static int checks = 0, failed = 0;
#define CHECK(ok) (checks++, (ok) ? void() : (failed++, void(std::printf("FAILED line %d: %s\n", __LINE__, #ok))))

int main() {
  constexpr uint32_t STEP = 5;  // the motor task of shaker.cpp
  uint32_t rock = 0;
  for (uint16_t ms : ROCK_MS) rock += ms;
  const uint32_t t0 = 0xFFFFFF00u;  // millis() wraps during the start

  {  // Rocks at full power whatever the target is, with a pause at every turn, and ends forward.
    Starter s;
    std::vector<bool> turns;
    bool last = false;
    float before = 0;
    for (uint32_t t = 0; t < rock + HOLD_MS; t += STEP) {
      const Drive d = s.step(t0 + t, 0.1f, 1.0f);
      if (t == 0 || d.reverse != last) {
        turns.push_back(d.reverse);
        CHECK(t == 0 || (before > 0 && d.level == 0));  // never turned around under power
      }
      CHECK(d.level == 0 || d.level == 1.0f);
      last = d.reverse;
      before = d.level;
    }
    CHECK(turns.size() == sizeof(ROCK_MS) / sizeof(ROCK_MS[0]) && turns.front() && !turns.back());
    const Drive d = s.step(t0 + rock + HOLD_MS, 0.7f, 1.0f);
    CHECK(d.level == 0.7f && !d.reverse);
    // A running motor is not rocked again, also not 50 days later when the clock comes round.
    CHECK(s.step(t0, 0.8f, 1.0f).level == 0.8f && !s.step(t0, 0.8f, 1.0f).reverse);
  }
  {  // Stops at once, also in the middle of the start; the next run rocks from the beginning.
    Starter s;
    CHECK(s.step(1000, 1, 1).reverse);
    CHECK(s.step(1030, 0, 1).level == 0 && !s.step(1030, 0, 1).reverse);
    CHECK(s.step(5000, 1, 1).reverse && !s.step(5075, 1, 1).reverse);
  }
  {  // The power limit of the panel page holds for the start too.
    Starter s;
    for (uint32_t t = 0; t < 2000; t += STEP) CHECK(s.step(t, 0.3f, 0.5f).level <= 0.5f);
  }
  std::printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
