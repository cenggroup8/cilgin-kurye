// Wiring check: shows how the strips are really connected. The same data goes to every
// usable output pin: 12 blocks of 86 LEDs. Block n starts with n white LEDs and then has
// its own colour. What each strip shows tells where its data comes from:
//   every strip shows 1 white + red      -> all DIN wires are joined to one data line
//   strips show different white counts   -> they are chained (DOUT to DIN) in that order
// The white LEDs are at the data input end of a strip.
#include <Arduino.h>

#include "soc/gpio_reg.h"

const uint8_t PINS[] = {2, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};
const int BLOCK = 86;
const int LEDS = 12 * BLOCK;
const uint8_t V = 30;  // low level: the current of the whole grid stays small

// red, green, blue, yellow, purple, cyan as {r, g, b}
const uint8_t COLOURS[6][3] = {{V, 0, 0}, {0, V, 0}, {0, 0, V}, {V, V, 0}, {V, 0, V}, {0, V, V}};

static uint32_t lowMask = 0, highMask = 0;
static uint8_t data[LEDS * 3];  // in the order of the strip: green, red, blue
static portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

static void IRAM_ATTR sendFrame() {
  portENTER_CRITICAL(&mux);
  uint32_t start = ESP.getCycleCount();
  for (int i = 0; i < LEDS * 3; i++) {
    const uint8_t byte = data[i];
    for (uint8_t bit = 0x80; bit; bit >>= 1) {
      const uint32_t high = (byte & bit) ? 168 : 84;  // 0.7 us or 0.35 us at 240 MHz
      while (ESP.getCycleCount() - start < 300) {}    // 1.25 us per bit
      start = ESP.getCycleCount();
      REG_WRITE(GPIO_OUT_W1TS_REG, lowMask);
      REG_WRITE(GPIO_OUT1_W1TS_REG, highMask);
      while (ESP.getCycleCount() - start < high) {}
      REG_WRITE(GPIO_OUT_W1TC_REG, lowMask);
      REG_WRITE(GPIO_OUT1_W1TC_REG, highMask);
    }
  }
  portEXIT_CRITICAL(&mux);
}

void setup() {
  Serial.begin(115200);
  for (uint8_t p : PINS) {
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW);
    if (p < 32) lowMask |= 1UL << p;
    else highMask |= 1UL << (p - 32);
  }
  for (int i = 0; i < LEDS; i++) {
    const int block = i / BLOCK, place = i % BLOCK;
    const uint8_t white[3] = {V, V, V};
    const uint8_t* c = place <= block ? white : COLOURS[block % 6];
    data[i * 3] = c[1];
    data[i * 3 + 1] = c[0];
    data[i * 3 + 2] = c[2];
  }
  Serial.println("wiring check running: count the white LEDs at the start of each strip");
}

void loop() {
  sendFrame();
  delay(200);
}
