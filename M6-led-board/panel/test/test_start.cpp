// The lobby and the countdown on the board (drawLobby and drawCountdown, src/team/led/board_renderer.cpp).
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "../src/boost.h"

using namespace led;

static int checks = 0, failed = 0;
#define CHECK(ok) (checks++, (ok) ? void() : (failed++, void(std::printf("FAILED line %d: %s\n", __LINE__, #ok))))

static boardlink::BoardState state(uint8_t phase, uint16_t timeLeft, int players) {
  boardlink::BoardState s;
  s.phase = phase;
  s.timeLeft = timeLeft;
  for (int i = 0; i < players; i++) {
    boardlink::Player p;
    p.id = uint8_t(i);
    p.team = uint8_t(i % 4);
    p.flags = boardlink::kInGame;
    p.u = i % 2 ? 1 - 18 / 500.0f : 18 / 500.0f;
    p.v = i / 2 % 2 ? 1 - 18 / 500.0f : 18 / 500.0f;
    s.players.push_back(p);
  }
  return s;
}

struct Board {
  BoardRenderer r;
  Frame f;
  uint8_t rgb[kLedCount * 3];
  float level = 1;
  uint32_t now = 1000;
  /** Draws one frame 50 ms later and returns its current, mA. */
  int step(const boardlink::BoardState& s) {
    now += 50;
    r.onState(s, now);
    r.draw(f, now, boardlink::BoardConfig{}, boardlink::LinkState::Connected);
    boost::finish(r, f, 0.5f, 3000, level, rgb);
    long sum = 0;
    for (uint8_t x : rgb) sum += x;
    return int(sum * 20 / 255) + kLedCount;
  }
};

static int quarter(int i) { return (ledU(i) > 0.5f) + 2 * (ledV(i) > 0.5f); }
static bool same(Rgb a, Rgb b) { return a.r == b.r && a.g == b.g && a.b == b.b; }
static bool lit(Rgb c) { return std::max({c.r, c.g, c.b}) > 60; }
/** The road LED next to a place given in crossings (0-5). */
static Rgb at(const Frame& f, float x, float y) { return f[nearestRoadLed(x / 5, y / 5)]; }

int main() {
  {  // Lobby: every street is lit, light runs in every quarter, and it is brighter where a player waits.
    Board b;
    const auto s = state(0, 300, 2);  // teams 0 and 1 are here
    for (int k = 0; k < 40; k++) b.step(s);
    int top[4] = {}, most = 0, jump = 0, last = b.step(s);
    bool moved[4] = {};
    for (int k = 0; k < 80; k++) {
      const Frame before = b.f;
      const int ma = b.step(s);
      most = std::max(most, ma);
      jump = std::max(jump, std::abs(ma - last));
      last = ma;
      for (int i = 0; i < kLedCount; i++) {
        if (ledSegment(i) < 0) continue;
        const Rgb c = b.f[i];
        CHECK(c.r || c.g || c.b);
        if (b.r.use(i) != BoardRenderer::Use::Scene || std::hypot(std::fabs(ledU(i) - 0.5f) - 0.5f, std::fabs(ledV(i) - 0.5f) - 0.5f) < 0.08f) continue;
        top[quarter(i)] = std::max({top[quarter(i)], int(c.r), int(c.g), int(c.b)});
        moved[quarter(i)] |= !same(c, before[i]);
      }
    }
    for (int t = 0; t < 4; t++) CHECK(moved[t] && (t < 2 ? top[t] > 150 : top[t] < 110));
    CHECK(most < 2300);
    CHECK(jump < 150);  // no flicker of the whole board
    const auto full = state(0, 300, 8);
    for (int k = 0; k < 200; k++) CHECK(b.step(full) < 2300);
  }
  {  // Countdown: thick red 3, 2 and 1, every other street white, also at the edge of the board.
    Board b;
    b.step(state(0, 300, 4));
    CHECK(b.r.countdownStep() == 0);
    const auto show = [&](int digit) {
      for (int k = 0; k < 32; k++) {  // 1.6 s
        CHECK(b.step(state(1, uint16_t(digit), 4)) < 2900);
        CHECK(b.r.countdownStep() == digit);  // the motors follow it
        for (int i = 0; i < kLedCount; i++) {  // red and white, nothing else
          const Rgb c = b.f[i];
          CHECK((c.g == 0 && c.b == 0) || (c.r == c.g && c.g == c.b));
          if (ledSegment(i) >= 0) CHECK(c.r > 0);
        }
      }
    };
    // The outline of a digit is bright red, a street inside it a weaker red, every other street white.
    const auto red = [&](float x, float y) { const Rgb c = at(b.f, x, y); return c.g == 0 && c.b == 0 ? int(c.r) : 0; };
    const auto outline = [&](float x, float y) { return red(x, y) > 100; };
    const auto inside = [&](float x, float y) { return red(x, y) > 70 && red(x, y) < 90; };
    const auto white = [&](float x, float y) { const Rgb c = at(b.f, x, y); return c.r > 40 && c.r == c.g && c.g == c.b; };
    show(3);
    CHECK(outline(1, 0.5f) && outline(1, 2.5f) && outline(1, 4.5f) && white(1, 1.5f) && white(1, 3.5f));
    CHECK(outline(3, 1.5f) && outline(4, 1.5f) && outline(3, 3.5f) && outline(4, 3.5f) && inside(2, 0.5f) && inside(3.5f, 2));
    CHECK(white(0.5f, 2) && white(4.5f, 3) && white(0, 2.4f) && white(5, 0.5f) && white(0.1f, 0) && white(0.5f, 5));
    CHECK(outline(1.5f, 0) && outline(3.5f, 0) && outline(2.5f, 5));  // red as far as the edge
    show(2);
    CHECK(outline(2.5f, 0) && outline(1.5f, 5));
    CHECK(outline(4, 1.5f) && white(1, 1.5f) && outline(1, 3.5f) && outline(2, 3.5f) && white(4, 3.5f) && inside(3, 2.5f));
    show(1);
    CHECK(outline(2.5f, 0) && white(1.5f, 0) && white(3.5f, 0) && outline(1.5f, 5) && outline(3.5f, 5));
    CHECK(outline(2, 2.5f) && outline(3, 2.5f) && outline(1, 1.5f) && inside(2.5f, 3) && white(4, 1.5f) && white(1, 3.5f));
    // Go: the colours of the teams run from the middle to the corners, every place gets the colour of its team.
    const auto colour = [&](float x, float y) {
      const Rgb c = at(b.f, x, y), t = kTeamColours[(x > 2.5f) + 2 * (y > 2.5f)];
      const float k = std::max({c.r, c.g, c.b}) / 255.0f;
      return k > 0.1f && std::abs(c.r - t.r * k) < 3 && std::abs(c.g - t.g * k) < 3 && std::abs(c.b - t.b * k) < 3;
    };
    int reach = 0;
    for (int k = 0; k < 24; k++) {  // 1.2 s
      CHECK(b.step(state(1, 0, 4)) < 2700);  // the motors run at the same time
      CHECK(b.r.countdownStep() == BoardRenderer::kGo);
      int n = 0;
      for (float d : {0.3f, 0.7f, 1.3f, 1.7f}) {  // on the streets 2 and 3, away from the middle
        const bool all = colour(2, 2 - d) && colour(3, 2 - d) && colour(2, 3 + d) && colour(3, 3 + d);
        n += all && n == int(d > 0.5f) + int(d > 1) + int(d > 1.5f);
      }
      CHECK(n >= reach);
      if (k == 3) CHECK(n == 0);
      reach = n;
    }
    CHECK(reach == 4 && colour(0.5f, 1) && colour(4.5f, 1) && colour(0.5f, 4) && colour(4.5f, 4));
    // The game starts: nothing of the countdown stays.
    b.step(state(2, 300, 0));
    CHECK(b.r.countdownStep() == 0);  // the motors stop
    CHECK(!lit(at(b.f, 3, 1.5f)) && !lit(at(b.f, 0, 2.3f)));
  }
  {  // An older server sends the time of the game in the countdown: no digit, the stores stay on.
    Board b;
    for (int k = 0; k < 30; k++) b.step(state(1, 300, 4));
    for (float y : {0.5f, 1.5f, 2.5f, 3.5f}) CHECK(!lit(at(b.f, 3, y)) && !lit(at(b.f, 4, y)));
    uint16_t store[2];
    CHECK(storeLeds(0, store, 2) > 0 && lit(b.f[store[0]]));
  }
  std::printf("%d checks, %d failed\n", checks, failed);
  return failed ? 1 : 0;
}
