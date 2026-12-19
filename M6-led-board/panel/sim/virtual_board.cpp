// Virtual board (I10, B plan of #28): the panel's server mode on the PC.
//
// The same code as on the ESP32 in server mode: the link (src/team/link, = firmware/src/link),
// the team renderer (src/team/led) and the uncut board's LED map. Only the network
// (real PC sockets) and the LED output (lines on stdout) are different. It finds the server
// like the board does: UDP broadcast, after 5 s the backup address.
//
// virtual_board.mjs starts it and shows the LEDs in the browser. Talk on stdin / stdout,
// one line each:
//   out  M <u0> <v0> <u1> <v1> ...  the LED places (0-65535), once at the start
//   out  F <hex rgb x LED count>     a frame, 30 per second (renderer colours, no gamma)
//   out  L <searching|connecting|connected> <phase -1..4>  link and game phase, on a change
//   out  V <mask> <duty> <ms>        a vibrate command came (the motors would run)
//   out  Q <hit|motor> <zone> <mag>  an earthquake event went to the server
//   in   hit <u> <v> <mag>           a hand hit at u, v (0-1) with strength 0-10
//   in   quit
//
//   virtual_board [--host <backup address>] [--port 47100]

#include <fcntl.h>
#include <unistd.h>

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>

#include "../src/team/led/board_renderer.h"
#include "../src/team/led/led_map_data_uncut.h"
#include "../src/team/link/link.h"
#include "net_socket.h"

namespace {

uint32_t nowMs() {
  using namespace std::chrono;
  static const auto t0 = steady_clock::now();
  return uint32_t(duration_cast<milliseconds>(steady_clock::now() - t0).count());
}

uint8_t zoneOf(float u, float v) {
  const int col = std::min(2, std::max(0, int(u * 3)));
  const int row = std::min(2, std::max(0, int(v * 3)));
  return uint8_t(row * 3 + col);
}

/** Same as the panel (server_link.cpp): one motor its own corner, the others the middle. */
uint8_t zoneOfMask(uint8_t mask) {
  switch (mask) {
    case 1: return 0;
    case 2: return 2;
    case 4: return 6;
    case 8: return 8;
    default: return 4;
  }
}

const char* linkName(boardlink::LinkState s) {
  switch (s) {
    case boardlink::LinkState::Connected: return "connected";
    case boardlink::LinkState::Connecting: return "connecting";
    default: return "searching";
  }
}

}  // namespace

int main(int argc, char** argv) {
  boardlink::LinkSettings set;
  set.backupHost = "127.0.0.1";
  set.fw = "virtual-0.1.0";
  set.board = "sanal-tahta";
  for (int i = 1; i + 1 < argc; i += 2) {
    if (!std::strcmp(argv[i], "--host")) set.backupHost = argv[i + 1];
    else if (!std::strcmp(argv[i], "--port")) set.port = uint16_t(std::atoi(argv[i + 1]));
  }
  std::setvbuf(stdout, nullptr, _IOFBF, 1 << 16);
  fcntl(0, F_SETFL, fcntl(0, F_GETFL, 0) | O_NONBLOCK);

  SocketNet net;
  boardlink::Link link(net, set);
  led::BoardRenderer renderer;
  led::Frame frame;

  std::printf("M");
  for (const auto& l : led::mapdata::kLeds) std::printf(" %u %u", l.u, l.v);
  std::printf("\n");
  std::fflush(stdout);

  uint32_t usedVersion = 0, lastFrame = 0, lastStatus = 0, eventId = 0, frames = 0, fps = 0, fpsAt = 0;
  std::string lastLink;
  int lastPhase = -2;
  std::string in;
  char hex[led::kLedCount * 6 + 1];
  static const char* const H = "0123456789abcdef";

  for (;;) {
    const uint32_t now = nowMs();
    link.poll(now);
    const bool connected = link.linkState() == boardlink::LinkState::Connected;

    // stdin: commands from the page
    char buf[256];
    ssize_t n;
    while ((n = read(0, buf, sizeof buf)) > 0) in.append(buf, size_t(n));
    if (n == 0) return 0;  // the page server went away
    for (size_t nl; (nl = in.find('\n')) != std::string::npos; in.erase(0, nl + 1)) {
      const std::string line = in.substr(0, nl);
      float u, v, mag;
      if (line == "quit") return 0;
      if (std::sscanf(line.c_str(), "hit %f %f %f", &u, &v, &mag) == 3 && connected) {
        boardlink::QuakeOut q;
        q.id = ++eventId;
        q.motor = false;
        q.mag = std::fmin(10.0f, std::fmax(0.0f, mag));
        q.peakG = std::pow(2.0f, (q.mag - 5) / 2);  // M6-2: strength = 5 + 2 log2(peak / 1 g)
        q.u = u;
        q.v = v;
        q.zone = zoneOf(u, v);
        q.conf = 0.9f;
        link.sendQuake(q);
        std::printf("Q hit %u %.1f\n", q.zone, q.mag);
      }
    }

    // Vibrate: the motors would run; the board reports the shaking at once (like the panel).
    boardlink::VibrateCmd cmd;
    while (link.takeVibrate(cmd)) {
      std::printf("V %u %.2f %u\n", cmd.mask, cmd.duty, cmd.ms);
      if (cmd.duty <= 0 || cmd.ms == 0) continue;  // stop: no shaking to report
      boardlink::QuakeOut q;
      q.id = ++eventId;
      q.motor = true;
      q.mag = std::fmin(10.0f, cmd.duty * 10.0f);
      q.zone = zoneOfMask(cmd.mask);
      q.u = (q.zone % 3 + 0.5f) / 3.0f;
      q.v = (int(q.zone / 3) + 0.5f) / 3.0f;
      q.conf = 1.0f;
      link.sendQuake(q);
      std::printf("Q motor %u %.1f\n", q.zone, q.mag);
    }

    if (connected && now - lastStatus >= 1000) {
      lastStatus = now;
      boardlink::StatusOut st;
      st.fw = set.fw;
      st.fps = uint16_t(fps);
      link.sendStatus(st);
    }

    const std::string ln = linkName(link.linkState());
    const int phase = link.hasState() ? link.latestState().phase : -1;
    if (ln != lastLink || phase != lastPhase) {
      lastLink = ln;
      lastPhase = phase;
      std::printf("L %s %d\n", ln.c_str(), phase);
    }

    if (now - lastFrame >= 33) {
      lastFrame = now;
      if (link.stateVersion() != usedVersion) {
        usedVersion = link.stateVersion();
        renderer.onState(link.latestState(), now);
        renderer.setWinners(link.latestState().winners);
      }
      renderer.draw(frame, now, link.config(), link.linkState());
      for (uint16_t i = 0; i < led::kLedCount; i++) {
        const uint8_t c[3] = {frame[i].r, frame[i].g, frame[i].b};
        for (int k = 0; k < 3; k++) {
          hex[i * 6 + k * 2] = H[c[k] >> 4];
          hex[i * 6 + k * 2 + 1] = H[c[k] & 15];
        }
      }
      hex[led::kLedCount * 6] = 0;
      std::printf("F %s\n", hex);
      std::fflush(stdout);
      frames++;
      if (now - fpsAt >= 1000) {
        fps = frames;
        frames = 0;
        fpsAt = now;
      }
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(2));
  }
}
