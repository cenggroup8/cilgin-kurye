// The flashes of a delivery point (drawPoints and flickOn, src/team/led/board_renderer.cpp).
#include <cstdio>

#include "../src/team/led/board_renderer.h"

using namespace led;

static int checks = 0, failed = 0;
#define CHECK(ok) (checks++, (ok) ? void() : (failed++, void(std::printf("FAILED line %d: %s\n", __LINE__, #ok))))

static bool same(Rgb a, Rgb b) { return a.r == b.r && a.g == b.g && a.b == b.b; }

int main() {
  constexpr int kFlash = 142;  // 7 in a second
  constexpr int kPeriod = 8 * kFlash + 200 + 750;
  boardlink::BoardState s;
  s.phase = 2;
  s.timeLeft = 200;
  const Rgb colour[2] = {kDefaultTones[0], kDefaultTones[2]};
  for (uint8_t i = 0; i < 2; i++) {
    boardlink::Player p;
    p.id = i;
    p.team = i;
    p.flags = boardlink::kInGame;
    p.u = p.v = i ? 1 - 18 / 500.0f : 18 / 500.0f;
    s.players.push_back(p);
    boardlink::DeliveryPoint d;
    d.owner = i;
    d.u = i ? 0.3f : 0.7f;
    d.v = 0.4f;
    s.points.push_back(d);
  }
  const uint16_t led[2] = {nearestRoadLed(0.7f, 0.4f), nearestRoadLed(0.3f, 0.4f)};
  CHECK(led[0] != led[1]);

  BoardRenderer r;
  Frame f, before;
  r.onState(s, kPeriod);
  int flashes = 0, longest = 0, dark = 0, together = 0, others = 0, onMs = 0;
  bool was = false;
  for (int t = 0; t < kPeriod; t++) {
    r.draw(f, kPeriod + t, boardlink::BoardConfig{}, boardlink::LinkState::Connected);
    const bool on = same(f[led[0]], colour[0]), other = same(f[led[1]], colour[1]);
    flashes += on && !was;
    onMs += on;
    together += on && other;
    was = on;
    dark = on ? 0 : dark + 1;
    if (dark > longest) longest = dark;
    // Between the flashes the LED is still on, in the same colour and brighter than a road.
    if (!on) CHECK(f[led[0]].b > 90 && f[led[0]].b < colour[0].b && f[led[0]].b > f[led[0]].r);
    // Only this one LED changes: the ones beside it stay as they are.
    if (t > 0) {
      others += !same(f[led[0] - 1], before[led[0] - 1]) || !same(f[led[0] + 1], before[led[0] + 1]);
    }
    before = f;
  }
  CHECK(flashes == 8);  // 5 and 3
  CHECK(longest >= 750 && longest < 900);
  CHECK(together < onMs);  // two players do not flash at the same moments
  CHECK(others == 0);

  boardlink::BoardConfig steady;
  steady.dpBlinkHz = 0;
  for (int t = 0; t < kPeriod; t += 10) {
    r.draw(f, 2 * kPeriod + t, steady, boardlink::LinkState::Connected);
    CHECK(same(f[led[0]], colour[0]));
  }
  std::printf("delivery points: %d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
