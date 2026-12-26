// Wi-Fi network for the ESP32 (M6-1). Only built for the board.
#pragma once
#ifdef ARDUINO
#include <WiFi.h>
#include <WiFiUdp.h>
#include <fcntl.h>
#include <lwip/sockets.h>

#include "net.h"

namespace boardlink {

class ArduinoNet : public Net {
 public:
  /** `localUdpPort`: the board's own UDP port; the server answers there. */
  explicit ArduinoNet(uint16_t localUdpPort = 47101) : localPort_(localUdpPort) {}

  bool ready() override {
    bool up = WiFi.status() == WL_CONNECTED;
    if (up && !udpOpen_) udpOpen_ = udp_.begin(localPort_) == 1;
    if (!up && udpOpen_) {
      udp_.stop();
      udpOpen_ = false;
    }
    return up && udpOpen_;
  }

  void udpSendTo(const std::string& host, uint16_t port, const uint8_t* data, size_t len) override {
    IPAddress ip;
    if (!ip.fromString(host.c_str())) return;
    udp_.beginPacket(ip, port);
    udp_.write(data, len);
    udp_.endPacket();
  }

  void udpBroadcast(uint16_t port, const uint8_t* data, size_t len) override {
    udp_.beginPacket(WiFi.broadcastIP(), port);
    udp_.write(data, len);
    udp_.endPacket();
  }

  size_t udpReceive(uint8_t* buf, size_t cap, std::string& fromHost) override {
    int n = udp_.parsePacket();
    if (n <= 0) return 0;
    fromHost = udp_.remoteIP().toString().c_str();
    if (static_cast<size_t>(n) > cap) {  // too big for us: drop it
      udp_.clear();  // drops the rest of this packet
      return 0;
    }
    return static_cast<size_t>(udp_.read(buf, cap));
  }

  void tcpConnect(const std::string& host, uint16_t port) override {
    // WiFiClient::connect would wait until the connection is open. On a slow network (a phone
    // hotspot) that takes longer than the LEDs may stand still, so the socket opens in the
    // background; the link part gives up after LinkSettings::connectTimeoutMs.
    tcpClose();
    IPAddress ip;
    if (!ip.fromString(host.c_str())) return;
    pending_ = lwip_socket(AF_INET, SOCK_STREAM, 0);
    if (pending_ < 0) return;
    lwip_fcntl(pending_, F_SETFL, lwip_fcntl(pending_, F_GETFL, 0) | O_NONBLOCK);
    sockaddr_in to = {};
    to.sin_family = AF_INET;
    to.sin_addr.s_addr = ip;
    to.sin_port = htons(port);
    if (lwip_connect(pending_, reinterpret_cast<sockaddr*>(&to), sizeof to) < 0 && errno != EINPROGRESS) dropPending();
  }

  TcpState tcpState() override {
    if (pending_ >= 0) return finishConnect();
    if (open_ && !tcp_.connected()) open_ = false;
    return open_ ? TcpState::Open : TcpState::Closed;
  }

  bool tcpSend(const uint8_t* data, size_t len) override { return open_ && tcp_.write(data, len) == len; }

  size_t tcpReceive(uint8_t* buf, size_t cap) override {
    if (!open_) return 0;
    int a = tcp_.available();
    if (a <= 0) return 0;
    int n = tcp_.read(buf, a < static_cast<int>(cap) ? a : static_cast<int>(cap));
    return n > 0 ? static_cast<size_t>(n) : 0;
  }

  void tcpClose() override {
    dropPending();
    tcp_.stop();
    open_ = false;
  }

 private:
  static constexpr int kSendWaitMs = 300;

  /** The socket is writable when the connection is open or has failed. */
  TcpState finishConnect() {
    fd_set done;
    FD_ZERO(&done);
    FD_SET(pending_, &done);
    timeval now = {0, 0};
    if (lwip_select(pending_ + 1, nullptr, &done, nullptr, &now) == 0) return TcpState::Connecting;
    int error = 0;
    socklen_t size = sizeof error;
    if (lwip_getsockopt(pending_, SOL_SOCKET, SO_ERROR, &error, &size) < 0 || error != 0) {
      dropPending();
      return TcpState::Closed;
    }
    // From here on the socket is used like one that WiFiClient opened itself.
    lwip_fcntl(pending_, F_SETFL, lwip_fcntl(pending_, F_GETFL, 0) & ~O_NONBLOCK);
    timeval wait = {0, kSendWaitMs * 1000};
    lwip_setsockopt(pending_, SOL_SOCKET, SO_SNDTIMEO, &wait, sizeof wait);
    lwip_setsockopt(pending_, SOL_SOCKET, SO_RCVTIMEO, &wait, sizeof wait);
    tcp_ = WiFiClient(pending_);
    tcp_.setNoDelay(true);  // small messages go at once
    pending_ = -1;
    open_ = true;
    return TcpState::Open;
  }

  void dropPending() {
    if (pending_ >= 0) lwip_close(pending_);
    pending_ = -1;
  }

  uint16_t localPort_;
  WiFiUDP udp_;
  WiFiClient tcp_;
  bool udpOpen_ = false;
  bool open_ = false;
  int pending_ = -1;  // socket that is still connecting
};

}  // namespace boardlink
#endif
