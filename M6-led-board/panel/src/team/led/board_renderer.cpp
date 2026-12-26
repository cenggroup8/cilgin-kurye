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

float ledUf(uint16_t i) { return mapdata::kLeds[i].u / 65535.0f; }
float ledVf(uint16_t i) { return mapdata::kLeds[i].v / 65535.0f; }

constexpr Rgb kRoad{28, 28, 28};

// A station is the corner LED of a store and the next LEDs of both roads that meet there. It is a bit
// brighter than one store LED was (about 1.5 times after gamma), and weaker than a player who waits on it.
constexpr int kStationArm = 3;
constexpr float kStationLift = 1.2f;

constexpr Rgb kRed{255, 0, 0};
constexpr Rgb kPuddle{70, 170, 255};
constexpr Rgb kWhite{255, 255, 255};
constexpr Rgb kQuake{255, 170, 40};  // amber: not the red of the obstacles, not the blue of a puddle
constexpr float kRingSpeed = 0.45f;  // of the board, per second
constexpr float kRingStart = 0.04f;

// "Find me". The flag of the server is on for 1 s; the eye needs longer to go from the phone to the board.
constexpr uint32_t kFindMeMs = 2500;
constexpr uint32_t kFindMePulseMs = 400;  // 2.5 flashes per second (more than 3 is bad for some people)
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
    case 0:  // lobby: roads breathe slowly, stores on, joined players shown where they wait
      drawRoads(f, kRoad);
      drawStations(f, 0.6f);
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
    if (!blinkOn(now, cfg.dpBlinkHz)) continue;
    f[led] = tone(cfg, team, toneIdx);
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
  // Calm copy: no flash, the stores grow brighter to the start.
  const float near = state_.timeLeft <= 1 ? 1.0f : (state_.timeLeft <= 3 ? 0.7f : 0.4f);
  drawRoads(f, kRoad);
  drawStations(f, near);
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
