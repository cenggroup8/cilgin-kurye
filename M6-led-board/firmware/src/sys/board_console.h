// What a console line does on the board (M6-3): the settings commands of settings.h, plus
// the test pattern on the strips, the restart that the main loop carries out and `loop`.
#pragma once
#include <cstdint>
#include <string>

#include "../led/output_stage.h"
#include "settings.h"

namespace sys {

class BoardConsole {
 public:
  BoardConsole(SettingsConsole& settings, led::OutputStage& stage) : settings_(settings), stage_(stage) {}

  /** Takes one line and returns the answer to print. */
  std::string handle(const std::string& line, uint32_t nowMs);

  /**
   * Call at the start of every round of the main loop. `loop` answers with the longest round
   * since the last `loop`; the motion sensor loses samples in rounds above 5000 us.
   */
  void loopStarted(uint32_t nowUs) {
    if (timing_ && nowUs - lastUs_ > longestUs_) longestUs_ = nowUs - lastUs_;
    timing_ = true;
    lastUs_ = nowUs;
  }

  /** `restart` was typed; restart after the answer is printed. */
  bool restartRequested() const { return restart_; }

 private:
  SettingsConsole& settings_;
  led::OutputStage& stage_;
  bool restart_ = false;
  bool timing_ = false;
  uint32_t lastUs_ = 0;
  uint32_t longestUs_ = 0;
};

/** `ma_est` of the status message is a 16 bit number (board_protocol.md `T`). */
inline uint16_t statusMa(uint32_t ma) { return ma > 0xFFFF ? 0xFFFF : static_cast<uint16_t>(ma); }

}  // namespace sys
