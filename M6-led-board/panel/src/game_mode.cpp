#include "game_mode.h"

#include <cmath>

#include "team/led/board_renderer.h"
#include "team/led/post_process.h"

namespace game {
namespace {

using boardlink::BoardState;

constexpr uint32_t STATE_MS = 66;  // sunucu gibi saniyede 15 durum
constexpr uint32_t GAME_MS = 240000, COUNTDOWN_MS = 6000, DELIVERY_EVERY_MS = 5000, DELIVERED_MS = 500;
const float START_U[8] = {0.04f, 0.0f, 0.96f, 1.0f, 0.0f, 0.04f, 1.0f, 0.96f};
const float START_V[8] = {0.0f, 0.04f, 0.0f, 0.04f, 0.96f, 1.0f, 0.96f, 1.0f};
const float SPEED[8] = {11, 9, 12, 8, 10, 13, 9, 11};  // m/s

const led::RoadGraph& graph() { return led::RoadGraph::board(); }
led::BoardRenderer& renderer() {
  static led::BoardRenderer r(graph());
  return r;
}

Phase ph = Lobby;
uint32_t phaseAt = 0, lastState = 0, gameLeft = GAME_MS, lastTick = 0;
led::RoadPos pos[8];
bool towardB[8];
uint32_t fallenUntil[8], findUntil[8];
uint8_t obstacle[kSegments];
int score[4];
uint8_t winners = 0;
uint32_t seq = 0, nextDelivery = 0, deliveredAt = 0;
int delivering = -1, nextPlayer = 0;
uint8_t pointSeg[8];
bool ready = false;

uint8_t randomSegment() { return rand() % graph().segmentCount(); }

void newMatch() {
  for (int i = 0; i < 8; i++) {
    pos[i] = graph().nearest(START_U[i], START_V[i]);
    towardB[i] = i % 2 == 0;
    fallenUntil[i] = findUntil[i] = 0;
    pointSeg[i] = randomSegment();
  }
  for (int& s : score) s = 0;
  gameLeft = GAME_MS;
  delivering = -1;
  nextDelivery = 0;
}

void ensure() {
  if (!ready) {
    ready = true;
    newMatch();
  }
}

bool before(uint32_t now, uint32_t until) { return until && int32_t(until - now) > 0; }

void tick(uint32_t now, float speed) {
  float dt = (now - lastTick) / 1000.0f;
  lastTick = now;
  if (dt > 0.2f) dt = 0.2f;
  if (ph == Countdown && now - phaseAt >= COUNTDOWN_MS) {
    ph = Playing;
    phaseAt = now;
    nextDelivery = now + DELIVERY_EVERY_MS;
  }
  if (ph != Playing) return;
  const uint32_t used = uint32_t(dt * 1000);
  gameLeft = gameLeft > used ? gameLeft - used : 0;
  if (gameLeft == 0) {
    finish(-1, now);
    return;
  }
  for (int i = 0; i < 8; i++)
    if (!before(now, fallenUntil[i])) graph().walk(pos[i], towardB[i], SPEED[i] * speed / 500.0f * dt);
  if (delivering >= 0 && now - deliveredAt >= DELIVERED_MS) {
    pointSeg[delivering] = randomSegment();
    delivering = -1;
  }
  if (delivering < 0 && int32_t(now - nextDelivery) >= 0) {
    delivering = nextPlayer = (nextPlayer + 3) % 8;
    score[delivering / 2]++;
    deliveredAt = now;
    nextDelivery = now + DELIVERY_EVERY_MS;
  }
}

void sendState(uint32_t now, float speed) {
  BoardState s;
  s.seq = ++seq;
  s.phase = ph == Searching ? 0 : uint8_t(ph);
  // 3, 2, 1 for 1.6 s each, then 0 ("go") for 1.2 s, like the server.
  s.timeLeft = ph == Countdown ? (now - phaseAt < 4800 ? 3 - (now - phaseAt) / 1600 : 0) : gameLeft / 1000;
  s.winners = winners;
  for (int i = 0; i < 8; i++) {
    const bool fallen = before(now, fallenUntil[i]);
    boardlink::Player p;
    p.id = i;
    p.team = i / 2;
    p.tone = i % 2;
    p.flags = boardlink::kInGame | boardlink::kBot | (fallen ? boardlink::kFallen : 0) |
              (before(now, findUntil[i]) ? boardlink::kFindMe : 0);
    graph().place(pos[i], p.u, p.v);
    const led::RoadSegment& seg = graph().segment(pos[i].seg);
    float du = graph().node(seg.b).u - graph().node(seg.a).u, dv = graph().node(seg.b).v - graph().node(seg.a).v;
    if (!towardB[i]) du = -du, dv = -dv;
    const float h = std::atan2(du, -dv) * 180.0f / 3.14159265f;
    p.heading = h < 0 ? h + 360 : h;
    p.speed = ph == Playing && !fallen ? SPEED[i] * speed : 0;
    s.players.push_back(p);
  }
  if (ph == Playing || ph == Pause) {
    for (int i = 0; i < 8; i++) {
      boardlink::DeliveryPoint dp;
      dp.owner = i;
      graph().place(led::RoadPos{pointSeg[i], 0.5f}, dp.u, dp.v);
      dp.delivered = delivering == i ? 1 : 0;
      s.points.push_back(dp);
    }
    for (uint8_t seg = 0; seg < kSegments; seg++)
      if (obstacle[seg]) s.obstacles.push_back({seg, obstacle[seg], 0});
  }
  renderer().onState(s, now);
}

}  // namespace

void setPhase(Phase p, uint32_t now) {
  ensure();
  // Lobi, geri sayim ve bitmis oyundan sonra baslatma yeni mac demektir.
  if (p == Lobby || p == Countdown || (p == Playing && ph == End)) newMatch();
  if (p != End) winners = 0;
  ph = p;
  phaseAt = lastTick = now;
  if (p == Playing) nextDelivery = now + DELIVERY_EVERY_MS;
  lastState = now - STATE_MS;
}

void finish(int team, uint32_t now) {
  ensure();
  winners = 0;
  if (team >= 0 && team < 4) {
    winners = 1 << team;
  } else {
    int best = 0;
    for (int v : score) best = v > best ? v : best;
    for (int t = 0; t < 4; t++)
      if (score[t] == best) winners |= 1 << t;
  }
  renderer().setWinners(winners);
  ph = End;
  phaseAt = now;
  lastState = now - STATE_MS;
}

void setObstacle(int segment, int type) {
  if (segment >= 0 && segment < kSegments && type >= 0 && type <= 4) obstacle[segment] = type;
}
void clearObstacles() {
  for (uint8_t& o : obstacle) o = 0;
}
const uint8_t* obstacles() { return obstacle; }

void findMe(uint32_t now) {
  static int who = 0;
  who = (who + 3) % 8;
  findUntil[who] = now + 1000;
}

void knockDown(uint32_t now) {
  static int who = 0;
  who = (who + 5) % 8;
  fallenUntil[who] = now + 3000;
}

void quake(float u, float v, float radius, uint32_t now, uint32_t ms) {
  ensure();
  for (int i = 0; i < 8; i++) {
    float pu, pv;
    graph().place(pos[i], pu, pv);
    if (std::hypot(pu - u, pv - v) <= radius) fallenUntil[i] = now + ms;
  }
}
void stopQuake() {
  for (uint32_t& t : fallenUntil) t = 0;
}

bool fallenRider(int i, uint32_t now, float& u, float& v, int& team) {
  if (i < 0 || i >= 8 || !before(now, fallenUntil[i])) return false;
  graph().place(pos[i], u, v);
  team = i / 2;
  return true;
}

Phase phase() { return ph; }
int timeLeft() { return gameLeft / 1000; }
const int* scores() { return score; }

void render(uint32_t now, uint8_t* rgb, float brightness, float speed) {
  ensure();
  tick(now, speed);
  if (now - lastState >= STATE_MS) {
    lastState = now;
    sendState(now, speed);
  }
  static led::Frame frame;
  static const boardlink::BoardConfig config;
  renderer().setWinners(winners);
  renderer().draw(frame, now, config,
                  ph == Searching ? boardlink::LinkState::Searching : boardlink::LinkState::Connected);
  // Dusuk parlaklikta sonuk yol zemini yuvarlanip kaybolmasin.
  const uint8_t floorValue = uint8_t(std::ceil(1.05f / brightness));
  for (uint16_t i = 0; i < led::kLedCount; i++) {
    const uint8_t in[3] = {frame[i].r, frame[i].g, frame[i].b};
    for (int k = 0; k < 3; k++) {
      uint8_t out = led::gamma8(in[k]);
      if (in[k] >= 20 && out < floorValue) out = floorValue;
      rgb[i * 3 + k] = out;
    }
  }
}

}  // namespace game
