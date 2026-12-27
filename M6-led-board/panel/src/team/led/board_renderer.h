// Layers and effects (M6-4): turns the board state into one LED frame.
//
// Five layers, from the bottom to the top. A higher layer covers a lower one
// on the same LED; the short effects are added on top of everything.
//   1 roads              dim white
//   2 obstacles          a red pattern for each of the three road obstacles, light blue for a puddle;
//                        over them the stations: the store corner and 3 LEDs of both roads, team colour
//   3 delivery points    one LED in the colour of their player: 5 quick flashes, 3 quick flashes, a rest,
//                        dim in between; a short flash when delivered
//   4 motorcycles        dot and short tail in the player colour; white for 1 s on "Find me";
//                        two dots on one LED take turns
//   5 short effects      earthquake ring, delivery flash
//
// Phase views: lobby (light runs from the stores into the streets), countdown (red 3, 2, 1 out of the blocks on white streets, then the colours run to the stores), game, pause, end (one or more winner teams), and the
// "searching" view while the board has no server.
//
//   renderer.onState(link.latestState(), millis());   // when the state version changes
//   renderer.draw(frame, millis(), link.config(), link.linkState());
//   outputStage.send(frame, millis());
#pragma once
#include <cstdint>

#include "../link/link_types.h"
#include "led_map.h"
#include "motion_smoother.h"

namespace led {

/** The 8 player colours used when the config has none (place = 2 × team + tone). */
extern const Rgb kDefaultTones[8];

/** Colour of a team store (contracts/README.md: blue, green, purple, yellow). */
extern const Rgb kTeamColours[4];

class BoardRenderer {
 public:
  explicit BoardRenderer(const RoadGraph& g = RoadGraph::board());

  /** A new board state. Starts the effects that begin with it. */
  void onState(const boardlink::BoardState& s, uint32_t nowMs);

  /**
   * Winner teams for the end view, as bits (bit i = team i). More than one bit is a draw.
   * Set from `BoardState.winners` (the `win` field of the S message) or by the demo; 0 shows all teams.
   */
  void setWinners(uint8_t teamMask) { winners_ = teamMask; }

  void draw(Frame& out, uint32_t nowMs, const boardlink::BoardConfig& cfg, boardlink::LinkState link);

  /**
   * What an LED shows, for the brightness and for the share of the current:
   *   Scene   roads, stores, obstacles
   *   Player  players and points: the current limit must not dim them
   *   Find    "find me": the player and where the player must go (the delivery point, or the store without
   *           a package), at most 3 LEDs each, at full brightness
   *   Ring    the ring of an earthquake, at full brightness as far as the current allows
   */
  enum class Use : uint8_t { Scene, Player, Find, Ring };
  Use use(uint16_t led) const { return led < kLedCount ? use_[led] : Use::Scene; }

  /** 0 no earthquake, 1 an earthquake goes on; grows and falls softly. The share of the ring follows it. */
  float quakeShare() const { return quakeShare_; }
  /** What the ring covers, as a sum of channel values after gamma: the current of the scene does not jump. */
  uint32_t covered() const { return covered_; }

  /** What the countdown shows: 3, 2, 1, then kGo; 0 outside it. The motors follow it. */
  static constexpr uint8_t kGo = 4;
  uint8_t countdownStep() const { return digit_; }

  const MotionSmoother& smoother() const { return smoother_; }

 private:
  void drawRoads(Frame& f, Rgb road);
  void drawStations(Frame& f, float level);
  void drawObstacles(Frame& f, uint32_t now);
  void drawPoints(Frame& f, uint32_t now, const boardlink::BoardConfig& cfg);
  void drawBikes(Frame& f, uint32_t now, const boardlink::BoardConfig& cfg);
  void drawFindMe(Frame& f, uint32_t now);
  void drawQuake(Frame& f, uint32_t now);
  void drawEffects(Frame& f, uint32_t now);
  void drawSearching(Frame& f, uint32_t now);
  void drawLobby(Frame& f, uint32_t now, float step);
  void drawCountdown(Frame& f, uint32_t now);
  void drawEnd(Frame& f, uint32_t now);
  Rgb tone(const boardlink::BoardConfig& cfg, uint8_t team, uint8_t toneIdx) const;

  struct Flash {
    float u = 0, v = 0;
    uint32_t startMs = 0;
    Rgb colour;
    bool on = false;
  };

  const RoadGraph& g_;
  MotionSmoother smoother_;
  boardlink::BoardState state_;
  uint32_t quakeStartMs_ = 0;  // on the clock of the board
  float quakeReach_ = 1;       // from the centre of the earthquake to the farthest LED
  bool haveState_ = false;
  uint32_t findMeStart_[kMaxPlayers] = {};
  bool findMeOn_[kMaxPlayers] = {};
  bool findMeSeen_[kMaxPlayers] = {};  // findMeStart_ is set
  std::array<Use, kLedCount> use_{};
  std::array<int8_t, kLedCount> station_{};  // team of a station LED, or -1
  float quakeShare_ = 0;
  uint32_t covered_ = 0;
  uint32_t lastDrawMs_ = 0;
  Flash flashes_[8];
  uint8_t winners_ = 0;
  float joined_[4] = {};  // lobby: 0 nobody of the team is here, 1 somebody is; grows and falls softly
  uint8_t digit_ = 0, digitBefore_ = 0;  // countdown: 3, 2, 1, then kGo; 0 for none
  uint32_t digitAt_ = 0;
};

// Small colour helpers, also used by the demo and the tests.
Rgb scale(Rgb c, float k);
Rgb add(Rgb a, Rgb b);

}  // namespace led
