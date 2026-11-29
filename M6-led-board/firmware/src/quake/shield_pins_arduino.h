// The shield pins on the ESP32 (Arduino core 3.x). Only built for the board.
#pragma once
#ifdef ARDUINO
#include <Arduino.h>

#include "motor_shield.h"

namespace quake {

class ArduinoShieldPins : public ShieldPins {
 public:
  void output(int pin) override { pinMode(pin, OUTPUT); }
  // The latch, clock and data lines go through a MOSFET level shifter: a rise
  // takes ~1 us on its pull-up, so each edge is held 5 us. Only used at start
  // (about 100 us for the byte).
  void write(int pin, bool high) override {
    digitalWrite(pin, high ? HIGH : LOW);
    delayMicroseconds(5);
  }
  bool pwmAttach(int pin, uint32_t hz, uint8_t bits) override { return ledcAttach(pin, hz, bits); }
  void pwmWrite(int pin, uint32_t value) override { ledcWrite(pin, value); }
};

}  // namespace quake
#endif
