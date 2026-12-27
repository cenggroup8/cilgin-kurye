#include "board_renderer.h"

#include <cmath>

#include "post_process.h"

namespace led {

using boardlink::BoardConfig;
using boardlink::BoardState;

namespace {
constexpr float kPi = 3.14159265f;

/** 0..1..0 once every `periodMs`. */
float wave(uint32_t now, uint32_t periodMs) {
  return 0.5f - 0.5f * std::cos(2 * kPi * static_cast<float>(now % periodMs) / periodMs);
}

bool blinkOn(uint32_t now, float hz) {
  if (!(hz > 0)) return true;
  const uint32_t period = static_cast<uint32_t>(1000.0f / hz);
  return period == 0 || (now % period) < period / 2;
}

/**
 * A delivery point, like the light of a message on a phone: 5 quick flashes, a short rest, 3 more, a
 * long rest. `hz` is the number of flashes in a second; 0 is always on.
 */
bool flickOn(uint32_t now, float hz) {
  if (!(hz > 0)) return true;
  constexpr uint32_t kFirst = 5, kSecond = 3, kShortRestMs = 200, kLongRestMs = 750;
  const uint32_t flash = static_cast<uint32_t>(1000.0f / hz);
  if (flash == 0) return true;
  uint32_t t = now % ((kFirst + kSecond) * flash + kShortRestMs + kLongRestMs);
  if (t >= kFirst * flash) {
    if (t < kFirst * flash + kShortRestMs) return false;
    t -= kFirst * flash + kShortRestMs;
    if (t >= kSecond * flash) return false;
  }
  return t % flash < flash * 55 / 100;
}

float ledUf(uint16_t i) { return mapdata::kLeds[i].u / 65535.0f; }
float ledVf(uint16_t i) { return mapdata::kLeds[i].v / 65535.0f; }

constexpr Rgb kRoad{28, 28, 28};

// A station is the corner LED of a store and the next LEDs of both roads that meet there. It is a bit
// brighter than one store LED was (about 1.5 times after gamma), and weaker than a player who waits on it.
constexpr int kStationArm = 3;
constexpr float kStationLift = 1.2f;

constexpr float kPointRest = 0.45f;  // a delivery point between its flashes
constexpr Rgb kRed{255, 0, 0};
constexpr Rgb kPuddle{70, 170, 255};
constexpr Rgb kWhite{255, 255, 255};
constexpr Rgb kQuake{255, 170, 40};  // amber: not the red of the obstacles, not the blue of a puddle
constexpr float kRingSpeed = 0.45f;  // of the board, per second
constexpr float kRingStart = 0.04f;

// "Find me". The flag of the server is on for 1 s; the eye needs longer to go from the phone to the board.
constexpr uint32_t kFindMeMs = 2500;
constexpr uint32_t kFindMePulseMs = 400;  // 2.5 flashes per second (more than 3 is bad for some people)

// Lobby: one wave of light per team, one team after the other around the board, so the current stays even.
constexpr uint32_t kLobbyMs = 4000;
constexpr float kLobbyTail = 0.4f;
constexpr uint8_t kLobbyTurn[4] = {0, 1, 3, 2};  // clockwise

// Countdown: thick digits out of the blocks between the streets, like a pixel clock: 3 blocks wide, 5 high.
// The streets around a block are its light. One row of bits per row of blocks, the west block first.
constexpr uint8_t kCountFrom = 3;
constexpr float kGoMs = 1200;  // after the 1 the colours of the teams run to the stores (M1 state/world.ts)
constexpr float kWipeMs = 400;
constexpr float kDigitLevel = 0.42f;
constexpr float kInside = 0.75f;  // the streets between two blocks of a digit: the outline reads first
constexpr uint8_t kDigits[kCountFrom + 1][5] = {
    {},
    {0b010, 0b110, 0b010, 0b010, 0b111},
    {0b111, 0b001, 0b111, 0b100, 0b111},
    {0b111, 0b001, 0b111, 0b001, 0b111},
};
constexpr Rgb kAround{56, 56, 56};  // every street that is not on the digit: white, but the supply is weak

/** 0 this place is not on the digit, 1 inside it (a street between two of its blocks), 2 on its outline. */
int onDigit(uint8_t digit, float u, float v) {
  int on = 0, off = 0;
  for (float dx : {-0.02f, 0.02f}) {  // the blocks that touch this place: 2, or 4 at a crossing
    for (float dy : {-0.02f, 0.02f}) {
      const int col = static_cast<int>(std::floor(u * 5 + dx)) - 1, row = static_cast<int>(std::floor(v * 5 + dy));
      const bool in = col >= 0 && col < 3 && row >= 0 && row < 5 && (kDigits[digit][row] >> (2 - col) & 1);
      in ? on++ : off++;
    }
  }
  return on == 0 ? 0 : off == 0 ? 1 : 2;
}
}  // namespace

// Four hues, a light and a dark tone each. Chosen so that the 8 differ by hue, not only by
// brightness (an LED dot is small): light = the team colour, dark = a clearly other hue next to it.
const Rgb kDefaultTones[8] = {
    {0, 170, 255},  {0, 0, 255},     // team 0 blue: sky blue, deep blue
    {120, 255, 0},  {0, 255, 60},    // team 1 green: lime, green
    {255, 0, 170},  {200, 0, 255},   // team 2 purple: pink, violet
    {255, 210, 0},  {255, 90, 0},    // team 3 yellow: yellow, orange
};

const Rgb kTeamColours[4] = {{0, 80, 255}, {0, 255, 60}, {255, 45, 234}, {255, 180, 0}};  // the hues of the logos as an LED shows them: blue for Alelade (no dark teal), pink purple for team 2

Rgb scale(Rgb c, float k) {
  if (k < 0) k = 0;
  if (k > 1) k = 1;
  return Rgb{static_cast<uint8_t>(c.r * k + 0.5f), static_cast<uint8_t>(c.g * k + 0.5f),
             static_cast<uint8_t>(c.b * k + 0.5f)};
}

Rgb add(Rgb a, Rgb b) {
  auto s = [](int x, int y) { return static_cast<uint8_t>(x + y > 255 ? 255 : x + y); };
  return Rgb{s(a.r, b.r), s(a.g, b.g), s(a.b, b.b)};
}

BoardRenderer::BoardRenderer(const RoadGraph& g) : g_(g), smoother_(g) {
  const auto* l = mapdata::kLeds;
  for (int i = 0; i < kLedCount; i++) {
    station_[i] = l[i].store;
    // Up to 3 LEDs further on the same strip. (At the end of a strip the next index can be far away.)
    for (int k = -kStationArm; k <= kStationArm && station_[i] < 0; k++) {
      const int s = i + k;
      if (s < 0 || s >= kLedCount || l[s].store < 0 || l[s].chain != l[i].chain || l[i].segment < 0) continue;
      if (std::hypot(ledUf(i) - ledUf(s), ledVf(i) - ledVf(s)) < 0.015f * kStationArm) station_[i] = l[s].store;
    }
  }
}

Rgb BoardRenderer::tone(const BoardConfig& cfg, uint8_t team, uint8_t toneIdx) const {
  const uint8_t k = static_cast<uint8_t>((team & 3) * 2 + (toneIdx & 1));
  const boardlink::Rgb c = cfg.tones[k];
  if (c.r == 0 && c.g == 0 && c.b == 0) return kDefaultTones[k];
  return Rgb{c.r, c.g, c.b};
}

void BoardRenderer::onState(const BoardState& s, uint32_t nowMs) {
  // Delivery flash: only when a point turns from waiting (0) to delivered (1). The server may
  // send `delivered = 1` in many states one after the other; that is still one delivery.
  for (const auto& p : s.points) {
    if (!p.delivered) continue;
    bool wasDelivered = false;
    for (const auto& q : state_.points) {
      if (q.delivered && std::fabs(q.u - p.u) < 0.01f && std::fabs(q.v - p.v) < 0.01f) wasDelivered = true;
    }
    if (haveState_ && wasDelivered) continue;
    Flash* slot = &flashes_[0];
    for (auto& f : flashes_) {
      if (!f.on || f.startMs < slot->startMs) slot = &f;
      if (!f.on) break;
    }
    *slot = Flash{p.u, p.v, nowMs, scale(kWhite, 0.45f), true};
  }
  // "Find me": the flash starts when the flag comes on.
  bool flag[kMaxPlayers] = {};
  for (const auto& p : s.players) {
    if (p.id < kMaxPlayers) flag[p.id] = p.flags & boardlink::kFindMe;
  }
  for (uint8_t i = 0; i < kMaxPlayers; i++) {
    if (flag[i] && !findMeOn_[i]) {
      findMeStart_[i] = nowMs;
      findMeSeen_[i] = true;
    }
    findMeOn_[i] = flag[i];
  }
  if (s.quake.on) {
    // The age comes with the delay of the network. The ring runs on the clock of the board and follows
    // the age only when it is far off: a new earthquake, or after a pause.
    const uint32_t start = nowMs - s.quake.ageMs;
    const int32_t off = static_cast<int32_t>(start - quakeStartMs_);
    const bool moved = s.quake.u != state_.quake.u || s.quake.v != state_.quake.v;
    if (!state_.quake.on || moved || off > 250 || off < -250) quakeStartMs_ = start;
    if (!state_.quake.on || moved) {
      quakeReach_ = 0;
      for (uint16_t i = 0; i < kLedCount; i++) {
        quakeReach_ = std::fmax(quakeReach_, std::hypot(ledUf(i) - s.quake.u, ledVf(i) - s.quake.v));
      }
    }
  }
  const uint8_t digit = s.phase != 1 || s.timeLeft > kCountFrom ? 0 : s.timeLeft == 0 ? kGo : static_cast<uint8_t>(s.timeLeft);
  if (digit != digit_) {
    digitBefore_ = digit_;
    digit_ = digit;
    digitAt_ = nowMs;
  }
  state_ = s;
  haveState_ = true;
  smoother_.onState(s, nowMs);
}

void BoardRenderer::draw(Frame& f, uint32_t now, const BoardConfig& cfg, boardlink::LinkState link) {
  f.fill(Rgb{});
  use_.fill(Use::Scene);
  covered_ = 0;
  const float step = static_cast<float>(now - lastDrawMs_) / 250.0f;  // 0.25 s from 0 to 1
  lastDrawMs_ = now;
  quakeShare_ = haveState_ && state_.quake.on ? std::fmin(1.0f, quakeShare_ + step) : std::fmax(0.0f, quakeShare_ - step);
  if (link != boardlink::LinkState::Connected || !haveState_) {
    drawSearching(f, now);
    return;
  }
  smoother_.update(now);
  switch (state_.phase) {
    case 0:  // lobby: joined players are shown where they wait
      drawLobby(f, now, step);
      drawBikes(f, now, cfg);
      break;
    case 1:  // countdown
      drawCountdown(f, now);
      break;
    case 3: {  // pause: the game stands, dim, and the stores pulse
      drawRoads(f, kRoad);
      drawObstacles(f, now);
      drawStations(f, 0.3f + 0.5f * wave(now, 2000));
      drawQuake(f, now);
      drawPoints(f, now, cfg);
      drawBikes(f, now, cfg);
      for (auto& c : f) c = scale(c, 0.35f);
      use_.fill(Use::Scene);  // dim, the ring too
      covered_ = 0;
      break;
    }
    case 4:  // end
      drawEnd(f, now);
      break;
    case 2:
    default:
      drawRoads(f, kRoad);
      drawObstacles(f, now);
      drawStations(f, 0.7f);  // over the obstacles: a closed road does not hide where the packages are
      drawQuake(f, now);
      drawPoints(f, now, cfg);
      drawBikes(f, now, cfg);
      drawEffects(f, now);
      drawFindMe(f, now);  // last: nothing may cover it
      return;
  }
  drawEffects(f, now);
}

// The LED of a strip at a crossing: on no road, but next to a road LED of its strip. (The LEDs
// after the last crossing of a strip have no road next to them and stay dark.) Both LEDs of a
// crossing are lit: one strip lies on the other, and the one on top is seen.
static bool atCrossing(uint16_t i) {
  const auto* l = mapdata::kLeds;
  if (l[i].segment >= 0 || l[i].store >= 0) return false;
  return (i > 0 && l[i - 1].chain == l[i].chain && l[i - 1].segment >= 0) ||
         (i + 1 < kLedCount && l[i + 1].chain == l[i].chain && l[i + 1].segment >= 0);
}

void BoardRenderer::drawRoads(Frame& f, Rgb road) {
  for (uint16_t i = 0; i < kLedCount; i++) {
    const auto& l = mapdata::kLeds[i];
    if (l.segment >= 0 || atCrossing(i)) f[i] = road;
  }
}

void BoardRenderer::drawStations(Frame& f, float level) {
  for (uint16_t i = 0; i < kLedCount; i++) {
    if (station_[i] >= 0) f[i] = scale(kTeamColours[station_[i] & 3], level * kStationLift);
  }
}

void BoardRenderer::drawObstacles(Frame& f, uint32_t now) {
  for (const auto& ob : state_.obstacles) {
    if (ob.segment >= mapdata::kSegmentCount) continue;
    const mapdata::SegmentRow& row = mapdata::kSegments[ob.segment];
    for (uint8_t k = 0; k < row.count; k++) {
      const uint16_t i = row.first + k;
      const uint8_t along = row.reversed ? row.count - 1 - k : k;
      Rgb c{};
      switch (ob.type) {
        case 1:  // heavy traffic: red dashes that crawl along the road
          c = ((along + now / 250) % 3 == 0) ? scale(kRed, 0.15f) : kRed;
          break;
        case 2:  // road work: solid red with a dark gap every third LED (a barrier)
          c = along % 3 == 1 ? Rgb{} : kRed;
          break;
        case 3:  // accident: the whole road blinks red, fast
          c = scale(kRed, 0.6f + 0.4f * wave(now, 2000));
          break;
        case 4:  // puddle: light blue that shimmers softly
          c = scale(kPuddle, 0.6f + 0.4f * wave(now + along * 170u, 1500));
          break;
        default:
          continue;
      }
      f[i] = c;
    }
  }
}

void BoardRenderer::drawPoints(Frame& f, uint32_t now, const BoardConfig& cfg) {
  for (const auto& p : state_.points) {
    if (p.delivered) continue;  // the flash effect shows it
    const uint16_t led = nearestRoadLed(p.u, p.v);
    if (led == kNoLed) continue;
    uint8_t team = 0, toneIdx = 0;
    for (const auto& pl : state_.players) {
      if (pl.id == p.owner) {
        team = pl.team;
        toneIdx = pl.tone;
      }
    }
    // Between the flashes it stays on, dim: the eye does not lose the place. Every player has another
    // moment, so the points do not all flash together.
    const Rgb c = tone(cfg, team, toneIdx);
    f[led] = flickOn(now + p.owner * 330u, cfg.dpBlinkHz) ? c : scale(c, kPointRest);
    use_[led] = Use::Player;
  }
}

void BoardRenderer::drawBikes(Frame& f, uint32_t now, const BoardConfig& cfg) {
  // Which dots are on which LED: two dots on one LED take turns, 300 ms each.
  uint16_t ledOf[kMaxPlayers];
  Rgb colourOf[kMaxPlayers];
  bool show[kMaxPlayers] = {};
  for (const auto& p : state_.players) {
    if (p.id >= kMaxPlayers) continue;
    const SmoothDot& d = smoother_.dot(p.id);
    if (!d.active || d.trailCount == 0) continue;
    Rgb c = tone(cfg, p.team, p.tone);
    if (p.flags & boardlink::kFallen) c = blinkOn(now, 4.0f) ? c : scale(c, 0.15f);
    ledOf[p.id] = d.trail[0];
    colourOf[p.id] = c;
    show[p.id] = true;
    // Tail: the LEDs just passed, fading.
    const uint8_t tail = cfg.tail < d.trailCount ? cfg.tail : d.trailCount - 1;
    for (uint8_t k = 1; k <= tail && k < d.trailCount; k++) {
      const float level = 0.35f / k;
      f[d.trail[k]] = add(scale(f[d.trail[k]], 0.5f), scale(c, level));
      use_[d.trail[k]] = Use::Player;
    }
  }
  for (uint8_t i = 0; i < kMaxPlayers; i++) {
    if (!show[i]) continue;
    uint8_t same[kMaxPlayers];
    uint8_t n = 0;
    for (uint8_t j = 0; j < kMaxPlayers; j++) {
      if (show[j] && ledOf[j] == ledOf[i]) same[n++] = j;
    }
    const uint8_t turn = same[(now / 300) % n];
    f[ledOf[i]] = colourOf[turn];
    use_[ledOf[i]] = Use::Player;
  }
}

void BoardRenderer::drawFindMe(Frame& f, uint32_t now) {
  // Between two flashes the normal picture is seen, and the other LEDs never change: the rest play on.
  if (now % kFindMePulseMs >= kFindMePulseMs * 6 / 10) return;
  // At most 3 LEDs: the one of the place and its neighbours on the strip.
  auto flash = [&](uint16_t led, Rgb side) {
    if (led >= kLedCount) return;
    for (int k = -1; k <= 1; k++) {
      const int i = led + k;
      if (i < 0 || i >= kLedCount || mapdata::kLeds[i].chain != mapdata::kLeds[led].chain) continue;
      // The next index can be on the next strip, far away.
      if (std::hypot(ledUf(i) - ledUf(led), ledVf(i) - ledVf(led)) > 0.03f) continue;
      f[i] = k == 0 ? kWhite : side;
      use_[i] = Use::Find;
    }
  };
  for (const auto& p : state_.players) {
    if (p.id >= kMaxPlayers || !findMeSeen_[p.id] || now - findMeStart_[p.id] >= kFindMeMs) continue;
    // Where to go: the own delivery point; without a package there is none, then the store.
    uint16_t goal = kNoLed;
    for (const auto& dp : state_.points) {
      if (dp.owner == p.id && !dp.delivered) goal = nearestRoadLed(dp.u, dp.v);
    }
    if (goal == kNoLed) storeLeds(p.team & 3, &goal, 1);
    flash(goal, kTeamColours[p.team & 3]);
    const SmoothDot& d = smoother_.dot(p.id);
    if (d.active && d.trailCount > 0) flash(d.trail[0], kWhite);  // last: the player is on top
  }
}

void BoardRenderer::drawQuake(Frame& f, uint32_t now) {
  // A bright ring grows from the centre over the whole board; when it is out, the next one starts.
  // It lies over the roads and the obstacles (after some earthquakes they are nearly everywhere) and
  // under the points and the players. Its LEDs show only the ring: mixed with an obstacle, a puddle
  // would flash white.
  const auto& q = state_.quake;
  if (!q.on) return;
  const uint32_t age = state_.phase == 3 ? q.ageMs : now - quakeStartMs_;  // stands still in a pause
  const float period = (quakeReach_ - kRingStart) / kRingSpeed;
  const float cycle = std::fmod(age / 1000.0f, period);
  const float radius = kRingStart + cycle * kRingSpeed;
  // Thinner as it grows: about the same number of LEDs, so the current stays within the limit.
  const float width = std::fmax(0.018f, 0.045f * std::fmin(1.0f, 0.15f / radius));
  const float level = (0.8f + 0.02f * q.mag) * (1.0f - 0.3f * cycle / period);
  for (uint16_t i = 0; i < kLedCount; i++) {
    const float d = std::hypot(ledUf(i) - q.u, ledVf(i) - q.v);
    const float k = 1.0f - std::fabs(d - radius) / width;
    if (k <= 0) continue;
    covered_ += gamma8(f[i].r) + gamma8(f[i].g) + gamma8(f[i].b);
    f[i] = scale(kQuake, (0.6f + 0.4f * k) * level);
    use_[i] = Use::Ring;
  }
}

void BoardRenderer::drawEffects(Frame& f, uint32_t now) {
  // Delivery flash: a bright burst around the point, 0.6 s.
  for (auto& fl : flashes_) {
    if (!fl.on) continue;
    const uint32_t age = now - fl.startMs;
    if (age > 600) {
      fl.on = false;
      continue;
    }
    const float level = 1.0f - age / 600.0f;
    const float radius = 0.02f + 0.05f * (age / 600.0f);
    for (uint16_t i = 0; i < kLedCount; i++) {
      const float d = std::hypot(ledUf(i) - fl.u, ledVf(i) - fl.v);
      if (d < radius) f[i] = add(f[i], scale(fl.colour, level * (1.0f - d / radius)));
    }
  }
}

void BoardRenderer::drawSearching(Frame& f, uint32_t now) {
  // Roads dark, the stores breathe in soft white.
  const Rgb soft = scale(Rgb{200, 200, 190}, 0.08f + 0.35f * wave(now, 3000));
  for (uint16_t i = 0; i < kLedCount; i++) {
    if (mapdata::kLeds[i].store >= 0) f[i] = soft;
  }
}

void BoardRenderer::drawCountdown(Frame& f, uint32_t now) {
  // A red digit, and every other street white. No flash: a new digit comes from the top and pushes the last
  // one away. After the 1 the colours of the teams run from the middle to the stores ("go"), then the game starts.
  if (digit_ == 0) {  // a server that does not send the number
    drawRoads(f, kRoad);
    drawStations(f, 0.55f);
    return;
  }
  const bool go = digit_ == kGo;
  const float age = static_cast<float>(now - digitAt_);
  const float line = go ? -1.0f : age / kWipeMs;  // 0 at the north edge, 1 at the south edge
  const float level = kDigitLevel * (1.3f - 0.3f * std::fmin(1.0f, age / 1000.0f));
  const float front = go ? age / (kGoMs * 0.85f) * 0.71f : -1.0f;  // from the middle, at the corners just before the start
  for (uint16_t i = 0; i < kLedCount; i++) {
    if (mapdata::kLeds[i].segment < 0 && mapdata::kLeds[i].store < 0 && !atCrossing(i)) continue;
    const float u = ledUf(i), v = ledVf(i);
    const float passed = front - std::hypot(u - 0.5f, v - 0.5f);
    if (passed >= 0) {  // a bright ring, a glow behind it
      f[i] = scale(kTeamColours[(u > 0.5f) + 2 * (v > 0.5f)], std::fmax(0.12f, 0.7f - passed * 3.6f));
      continue;
    }
    const bool fresh = v <= line;
    const uint8_t digit = fresh ? digit_ : digitBefore_;
    const int part = digit <= kCountFrom ? onDigit(digit, u, v) : 0;
    f[i] = part ? scale(kRed, (fresh ? level : kDigitLevel) * (part == 2 ? 1.0f : kInside)) : kAround;
  }
}

void BoardRenderer::drawLobby(Frame& f, uint32_t now, float step) {
  // Every quarter of the city glows in the colour of its team, and light runs from the store into the
  // streets. A team with a player in the lobby is much brighter: the board shows who is here.
  // The levels are low on purpose: a lobby can last long, and the power supply is weak (about 2 A in all).
  bool here[4] = {};
  for (const auto& p : state_.players) here[p.team & 3] = true;
  float front[4];
  for (uint8_t t = 0; t < 4; t++) {
    joined_[t] = here[t] ? std::fmin(1.0f, joined_[t] + step / 3) : std::fmax(0.0f, joined_[t] - step / 3);
    // From 0 at the store to 1 in the middle of the board, and on until the tail is gone.
    front[t] = static_cast<float>((now + kLobbyMs - kLobbyTurn[t] * (kLobbyMs / 4)) % kLobbyMs) / kLobbyMs * (1 + kLobbyTail);
  }
  for (uint16_t i = 0; i < kLedCount; i++) {
    if (mapdata::kLeds[i].segment < 0 && !atCrossing(i)) continue;
    const float u = ledUf(i), v = ledVf(i);
    const uint8_t t = (u > 0.5f) + 2 * (v > 0.5f);
    const float behind = front[t] - std::fmin(u, 1 - u) - std::fmin(v, 1 - v);  // along the streets, not through the houses
    float wave = 0;
    if (behind >= 0 && behind < kLobbyTail) wave = 1 - behind / kLobbyTail;
    else if (behind < 0 && behind > -0.04f) wave = 1 + behind / 0.04f;  // a soft front
    const float rest = 0.12f + 0.04f * joined_[t], top = 0.38f + 0.4f * joined_[t];
    f[i] = scale(kTeamColours[t], rest + (top - rest) * wave * wave);
  }
  drawStations(f, 0.6f);
}

void BoardRenderer::drawEnd(Frame& f, uint32_t now) {
  // A chase along every road in the winner colour; a draw takes turns between the winners.
  // Everything else is dark: an LED this dim cannot show a mixed colour, a faint yellow or purple is red.
  uint8_t mask = winners_ & 0x0F;
  if (mask == 0) mask = 0x0F;
  uint8_t teams[4];
  uint8_t n = 0;
  for (uint8_t t = 0; t < 4; t++) {
    if (mask & (1u << t)) teams[n++] = t;
  }
  const uint8_t shown = teams[(now / 1500) % n];
  const Rgb c = kTeamColours[shown];
  for (uint16_t i = 0; i < kLedCount; i++) {
    const auto& l = mapdata::kLeds[i];
    const uint8_t t = station_[i] & 3;
    if (station_[i] >= 0) {
      if (mask & (1u << t)) f[i] = scale(kTeamColours[t], 0.5f + 0.5f * wave(now, 800));
    } else if (l.segment >= 0) {
      const mapdata::SegmentRow& row = mapdata::kSegments[l.segment];
      const uint16_t k = static_cast<uint16_t>(i - row.first);
      const uint16_t along = row.reversed ? row.count - 1 - k : k;
      if ((along + now / 220) % 6 < 2) f[i] = c;
    }
  }
}

}  // namespace led
