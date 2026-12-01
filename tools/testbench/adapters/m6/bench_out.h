// Small helpers for the C++ programs of the bench (sensor.cpp, leds.cpp): the output lines
// of the bench (README "Output"), the params (BENCH_<NAME> environment variables), the page
// controls (one line each on the standard input) and a clock. Not a part of the firmware.
#pragma once
#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>

namespace bench {

/** A param of the scenario, or `fallback`. */
inline double param(const char* name, double fallback) {
  const char* v = std::getenv(name);
  if (!v || !*v) return fallback;
  char* end = nullptr;
  double d = std::strtod(v, &end);
  return end && *end == 0 ? d : fallback;
}
inline std::string paramText(const char* name, const char* fallback) {
  const char* v = std::getenv(name);
  return v && *v ? std::string(v) : std::string(fallback);
}

/** One output line, flushed at once (the bench reads it while the program runs). */
inline void line(const char* fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  std::vfprintf(stdout, fmt, ap);
  va_end(ap);
  std::fputc('\n', stdout);
  std::fflush(stdout);
}
inline void metric(const char* name, double value, const char* unit) { line("@metric %s %.4g %s", name, value, unit); }
inline void check(const char* name, bool ok, const std::string& detail) {
  line("@check \"%s\" %s %s", name, ok ? "ok" : "fail", detail.c_str());
}
inline std::string fmt(const char* f, ...) {
  char buf[512];
  va_list ap;
  va_start(ap, f);
  std::vsnprintf(buf, sizeof buf, f, ap);
  va_end(ap);
  return buf;
}

/** The lines of the standard input, read by a thread so the main loop never waits. */
class Input {
 public:
  Input() {
    std::thread([this] {
      std::string s;
      while (std::getline(std::cin, s)) {
        std::lock_guard<std::mutex> g(m_);
        lines_.push_back(s);
      }
      std::lock_guard<std::mutex> g(m_);
      lines_.push_back("quit");  // the bench closed the input: end as at Stop
    }).detach();
  }
  bool next(std::string& out) {
    std::lock_guard<std::mutex> g(m_);
    if (lines_.empty()) return false;
    out = lines_.front();
    lines_.pop_front();
    if (!out.empty() && out.back() == '\r') out.pop_back();
    return true;
  }

 private:
  std::mutex m_;
  std::deque<std::string> lines_;
};

/** Seconds since the program started. */
class Clock {
 public:
  double now() const { return std::chrono::duration<double>(std::chrono::steady_clock::now() - t0_).count(); }
  /** Waits until `t` seconds (sleeps, then waits the last 2 ms, so 60 frames a second also work on Windows). */
  void until(double t) const {
    double left = t - now();
    if (left > 0.003) std::this_thread::sleep_for(std::chrono::duration<double>(left - 0.002));
    while (now() < t) std::this_thread::yield();
  }

 private:
  std::chrono::steady_clock::time_point t0_ = std::chrono::steady_clock::now();
};

}  // namespace bench
