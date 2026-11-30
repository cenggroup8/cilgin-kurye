#include "board_console.h"

#include <vector>

#include "../led/led_map.h"
#include "../led/test_pattern.h"
#include "../quake/calibration.h"

namespace sys {

namespace {

// The calibration names are the ones that M6-2 reads, so they are asked from its loader
// and not written down a second time.
std::vector<std::string> calibrationNames() {
  struct Asked : quake::SettingsStore {
    mutable std::vector<std::string> keys;
    bool getFloat(const char* key, float&) const override {
      keys.emplace_back(key);
      return false;
    }
    void putFloat(const char*, float) override {}
  } store;
  quake::loadCalibration(store);
  return store.keys;
}

/** For an accepted `set cal.<name>` with a name that nothing reads: a line that says so. */
std::string unknownCalibration(const std::string& line, const std::string& answer) {
  constexpr const char* kPrefix = "ok cal.";
  if (answer.rfind(kPrefix, 0) != 0 || line.find("set ") == std::string::npos) return "";
  const std::string name = answer.substr(7, answer.find(' ', 7) - 7);
  std::string known;
  for (const std::string& key : calibrationNames()) {
    if (key == name) return "";
    known += " " + key;
  }
  return "\nwarning: no calibration value is called " + name + "; names:" + known;
}

}  // namespace

std::string BoardConsole::handle(const std::string& line, uint32_t nowMs) {
  const size_t first = line.find_first_not_of(" \t");
  if (first != std::string::npos && line.substr(first, line.find_last_not_of(" \t") - first + 1) == "loop") {
    const std::string answer = "longest loop " + std::to_string(longestUs_) + " us";
    longestUs_ = 0;
    timing_ = false;  // the round that prints the answer does not count
    return answer;
  }
  ConsoleAction action;
  const std::string answer = settings_.handle(line, action);
  if (action.kind == ConsoleAction::Restart) restart_ = true;
  if (action.kind != ConsoleAction::TestPattern) return answer + unknownCalibration(line, answer);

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
