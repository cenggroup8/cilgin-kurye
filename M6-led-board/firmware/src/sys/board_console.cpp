#include "board_console.h"

#include "../led/led_map.h"
#include "../led/test_pattern.h"

namespace sys {

std::string BoardConsole::handle(const std::string& line, uint32_t nowMs) {
  ConsoleAction action;
  const std::string answer = settings_.handle(line, action);
  if (action.kind == ConsoleAction::Restart) restart_ = true;
  if (action.kind != ConsoleAction::TestPattern) return answer;

  led::Pattern pattern;
  if (!led::patternFromName(action.pattern.c_str(), pattern)) {
    return "error: test <off|pieces|chase|segment|white> [segment]";
  }
  if (pattern == led::Pattern::Segment && (action.arg < 0 || action.arg >= led::mapdata::kSegmentCount)) {
    return "error: segment must be 0-" + std::to_string(led::mapdata::kSegmentCount - 1);
  }
  stage_.setPattern(pattern, nowMs, static_cast<uint8_t>(action.arg));
  return answer;
}

}  // namespace sys
