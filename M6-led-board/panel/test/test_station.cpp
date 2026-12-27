// The stations on the board: the corner LED of a store and 3 LEDs of both roads (src/team/led/board_renderer.h).
#include <cstdio>
#include <cmath>
#include <set>

#include "../src/team/led/board_renderer.h"
#include "../src/team/led/post_process.h"

using namespace led;

static int checks = 0, failed = 0;
#define CHECK(ok) (checks++, (ok) ? void() : (failed++, void(std::printf("FAILED line %d: %s\n", __LINE__, #ok))))

static bool same(Rgb a, Rgb b) { return a.r == b.r && a.g == b.g && a.b == b.b; }
static int sum(Rgb c) { return gamma8(c.r) + gamma8(c.g) + gamma8(c.b); }

static Frame draw(const boardlink::BoardState& s, uint32_t now = 1000) {
  BoardRenderer r;
  Frame f;
  r.onState(s, now);
  r.draw(f, now, boardlink::BoardConfig{}, boardlink::LinkState::Connected);
  return f;
}

/** The LEDs that must be lit for a team: the 2 of the corner (one strip lies on the other), 3 east or west, 3 north or south. */
static std::set<int> station(int team) {
  const float cu = team % 2, cv = team / 2;
  std::set<int> out;
  for (int i = 0; i < kLedCount; i++) {
    // The end of a strip behind the corner belongs to nothing and stays dark.
    if (mapdata::kLeds[i].segment < 0 && mapdata::kLeds[i].store < 0) continue;
    const float du = std::fabs(ledU(i) - cu), dv = std::fabs(ledV(i) - cv);
    if ((du < 0.001f && dv < 0.04f) || (dv < 0.001f && du < 0.04f)) out.insert(i);
  }
  return out;
}

int main() {
  boardlink::BoardState game;
  game.phase = 2;
  const Frame f = draw(game);
  std::set<int> all;
  for (int t = 0; t < 4; t++) {
    const auto leds = station(t);
    CHECK(leds.size() == 8);  // 2 + 3 + 3
    all.insert(leds.begin(), leds.end());
    for (int i : leds) {
      CHECK(same(f[i], f[*leds.begin()]) && sum(f[i]) > 0);
      // Brighter than the one LED was (level 0.7), weaker than a player of the team who waits on it.
      CHECK(sum(f[i]) > 1.3f * sum(scale(kTeamColours[t], 0.7f)));
      CHECK(sum(f[i]) < sum(kTeamColours[t]));
    }
  }
  const Rgb road = f[nearestRoadLed(0.1f, 0)];
  for (int i = 0; i < kLedCount; i++) {
    if (!all.count(i)) CHECK(same(f[i], road) || same(f[i], Rgb{}));  // nothing else changed colour
  }

  {  // Every obstacle on both roads of the corner of team 0: the station stays, the rest of the road shows it.
    for (uint8_t type = 1; type <= 4; type++) {
      boardlink::BoardState s = game;
      s.obstacles = {{0, type, 0}, {30, type, 0}};
      const Frame g = draw(s);
      for (int i : station(0)) CHECK(same(g[i], f[i]));
      int changed = 0;
      for (int i = 0; i < kLedCount; i++) changed += !same(g[i], f[i]);
      CHECK(changed > 15);
    }
  }
  {  // A player who waits in the station is seen in their own colour.
    boardlink::BoardState s = game;
    boardlink::Player p;
    p.flags = boardlink::kInGame;
    p.u = p.v = 18 / 500.0f;
    s.players = {p};
    const Frame g = draw(s);
    int dots = 0;
    for (int i = 0; i < kLedCount; i++) dots += same(g[i], kDefaultTones[0]);
    CHECK(dots == 1);
  }
  for (uint8_t phase : {0, 1, 3, 4}) {  // the station has its colour in every view
    boardlink::BoardState s = game;
    s.phase = phase;
    const Frame g = draw(s);
    for (int t = 0; t < 4; t++) {
      const auto leds = station(t);
      for (int i : leds) CHECK(sum(g[i]) > 0 && same(g[i], g[*leds.begin()]));
    }
  }
  std::printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
