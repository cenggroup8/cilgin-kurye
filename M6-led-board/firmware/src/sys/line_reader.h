// Lines from the USB cable (M6-3), one character at a time, so the main loop never waits.
#pragma once
#include <cstddef>
#include <string>

namespace sys {

class LineReader {
 public:
  static constexpr size_t kMaxLine = 128;

  /** One character. True when a line is ready for `take()`. */
  bool add(char c) {
    if (c == '\r' || c == '\n') {
      const bool ready = !tooLong_ && !line_.empty();
      if (!ready) line_.clear();
      tooLong_ = false;
      return ready;
    }
    if (c == '\b' || c == 127) {
      if (!line_.empty()) line_.pop_back();
    } else if (line_.size() >= kMaxLine) {
      tooLong_ = true;  // dropped whole: half a command must not run
    } else {
      line_ += c;
    }
    return false;
  }

  std::string take() {
    std::string out;
    out.swap(line_);
    return out;
  }

 private:
  std::string line_;
  bool tooLong_ = false;
};

}  // namespace sys
