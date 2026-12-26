// LED chain test: 6 horizontal strips chained DOUT to DIN on one pin, 6 vertical strips on a
// second pin, 86 LEDs each (516 per chain). A bring-up program, not the board program.
//
// Chain A: y1 (top) .. y6 (bottom). Chain B: d1 (left) .. d6 (right). By default the chains
// run as a snake (every second strip backwards); `ters y2` turns one strip around.
// Serial monitor: 115200 baud. Type `yardim` for the commands (in Turkish).

#include <Arduino.h>
#include <Preferences.h>

#include "soc/gpio_reg.h"

namespace {

constexpr int LINES = 6;          // strips per direction
constexpr int LEDS = 86;          // per strip
constexpr int CHAIN = LINES * LEDS;
constexpr int STEP = 17;          // LEDs from one crossing to the next: 0, 17, ... 85

struct Rgb {
  uint8_t r, g, b;
};

enum class Mode : uint8_t { Solid, Order, Rainbow, Cross, Courier };

Preferences flash;
int pinA = 16, pinB = 17;
uint16_t reversed = 0;  // bit s: strip s (0-5 y, 6-11 d) runs from right to left / bottom to top
bool grbOrder = true;
uint32_t maxMa = 4000;

Mode mode = Mode::Courier;
Rgb solid = {0, 0, 40};

Rgb chain[2][CHAIN];
uint32_t zeroMask[CHAIN * 24];
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

// --- output: both chains at the same time ----------------------------------------------

void IRAM_ATTR clockOut(uint32_t all) {
  portENTER_CRITICAL(&mux);
  uint32_t start = ESP.getCycleCount() - 300;
  for (int i = 0; i < CHAIN * 24; i++) {
    const uint32_t zero = zeroMask[i];
    while (ESP.getCycleCount() - start < 300) {}  // 1.25 us per bit at 240 MHz
    start = ESP.getCycleCount();
    REG_WRITE(GPIO_OUT_W1TS_REG, all);
    while (ESP.getCycleCount() - start < 84) {}  // a 0 ends here (0.35 us)
    REG_WRITE(GPIO_OUT_W1TC_REG, zero);
    while (ESP.getCycleCount() - start < 168) {}  // a 1 ends here (0.7 us)
    REG_WRITE(GPIO_OUT_W1TC_REG, all);
  }
  portEXIT_CRITICAL(&mux);
}

void send() {
  // Power limit: 20 mA per colour at 255 and 1 mA per LED that is off.
  uint32_t sum = 0;
  for (auto& c : chain)
    for (const Rgb& p : c) sum += p.r + p.g + p.b;
  const float lit = sum * 20.0f / 255.0f;
  const float idle = 2 * CHAIN * 1.0f;
  float f = 1.0f;
  if (lit > 0 && lit + idle > maxMa) f = maxMa > idle ? (maxMa - idle) / lit : 0.0f;

  const uint32_t pinMask[2] = {1UL << pinA, 1UL << pinB};
  memset(zeroMask, 0, sizeof(zeroMask));
  for (int c = 0; c < 2; c++) {
    for (int i = 0; i < CHAIN; i++) {
      const Rgb p = chain[c][i];
      const uint8_t r = p.r * f, g = p.g * f, b = p.b * f;
      const uint32_t word = grbOrder ? (uint32_t(g) << 16 | uint32_t(r) << 8 | b)
                                     : (uint32_t(r) << 16 | uint32_t(g) << 8 | b);
      for (int bit = 0; bit < 24; bit++)
        if (!(word & (0x800000UL >> bit))) zeroMask[i * 24 + bit] |= pinMask[c];
    }
  }
  clockOut(pinMask[0] | pinMask[1]);
}

// --- grid ------------------------------------------------------------------------------

/** LED `i` of strip `s` (0-5 horizontal from the top, 6-11 vertical from the left). */
Rgb& led(int s, int i) {
  const int at = (reversed >> s) & 1 ? LEDS - 1 - i : i;
  return chain[s / LINES][(s % LINES) * LEDS + at];
}

void fillGrid(Rgb c) {
  for (int s = 0; s < 2 * LINES; s++)
    for (int i = 0; i < LEDS; i++) led(s, i) = c;
}

/** A place on the roads, in LEDs from the top left corner, lights both strips at a crossing. */
void light(int x, int y, Rgb c) {
  if (x < 0 || x >= LEDS || y < 0 || y >= LEDS) return;
  if (y % STEP == 0 && y / STEP < LINES) led(y / STEP, x) = c;
  if (x % STEP == 0 && x / STEP < LINES) led(LINES + x / STEP, y) = c;
}

Rgb wheel(uint8_t p) {
  if (p < 85) return {uint8_t(255 - p * 3), uint8_t(p * 3), 0};
  if (p < 170) return {0, uint8_t(255 - (p - 85) * 3), uint8_t((p - 85) * 3)};
  return {uint8_t((p - 170) * 3), 0, uint8_t(255 - (p - 170) * 3)};
}

// --- couriers: the game in small --------------------------------------------------------

constexpr int COURIERS = 8;
constexpr int TAIL = 4;
const Rgb TEAM[4] = {{0, 0, 140}, {0, 140, 0}, {140, 0, 0}, {140, 100, 0}};  // blue green red yellow

struct Courier {
  int x, y, dx, dy;
  int tx[TAIL], ty[TAIL];
} couriers[COURIERS];

void turn(Courier& c) {
  // At a crossing: straight on or to a side, never back, never off the board.
  const int dirs[4][2] = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
  int choice[4], n = 0;
  for (int d = 0; d < 4; d++) {
    const int nx = c.x + dirs[d][0] * STEP, ny = c.y + dirs[d][1] * STEP;
    const bool back = dirs[d][0] == -c.dx && dirs[d][1] == -c.dy;
    if (!back && nx >= 0 && nx < LEDS && ny >= 0 && ny < LEDS) choice[n++] = d;
  }
  const int d = choice[esp_random() % n];
  c.dx = dirs[d][0];
  c.dy = dirs[d][1];
}

void startCouriers() {
  const int corner = (LINES - 1) * STEP;
  for (int i = 0; i < COURIERS; i++) {
    Courier& c = couriers[i];
    const int team = i % 4;
    c.x = (team & 1) ? corner : 0;
    c.y = (team & 2) ? corner : 0;
    c.dx = c.dy = 0;
    if (i >= 4) c.x = (team & 1) ? corner - 2 * STEP : 2 * STEP;
    for (int t = 0; t < TAIL; t++) c.tx[t] = c.x, c.ty[t] = c.y;
    turn(c);
  }
}

void drawCouriers(uint32_t now) {
  static uint32_t moved = 0;
  if (now - moved >= 60) {
    moved = now;
    for (Courier& c : couriers) {
      for (int t = TAIL - 1; t > 0; t--) c.tx[t] = c.tx[t - 1], c.ty[t] = c.ty[t - 1];
      c.tx[0] = c.x;
      c.ty[0] = c.y;
      c.x += c.dx;
      c.y += c.dy;
      if (c.x % STEP == 0 && c.y % STEP == 0) turn(c);
    }
  }
  fillGrid({6, 6, 6});  // the roads
  for (int i = 0; i < COURIERS; i++) {
    const Courier& c = couriers[i];
    const Rgb team = TEAM[i % 4];
    for (int t = TAIL - 1; t >= 0; t--) {
      const int dim = t + 2;
      light(c.tx[t], c.ty[t], {uint8_t(team.r / dim), uint8_t(team.g / dim), uint8_t(team.b / dim)});
    }
    light(c.x, c.y, team);
  }
}

// --- pictures ---------------------------------------------------------------------------

String stripName(int s) { return String(s < LINES ? "y" : "d") + (s % LINES + 1); }

void draw(uint32_t now) {
  if (mode == Mode::Courier) {
    drawCouriers(now);
    return;
  }
  fillGrid({0, 0, 0});
  if (mode == Mode::Solid) {
    fillGrid(solid);
  } else if (mode == Mode::Order) {
    // One strip after the other: green, with the left / top end red.
    const int s = (now / 1500) % (2 * LINES);
    for (int i = 0; i < LEDS; i++) led(s, i) = i < 6 ? Rgb{120, 0, 0} : Rgb{0, 60, 0};
    static int said = -1;
    if (said != s) {
      said = s;
      Serial.print("su an: ");
      Serial.println(stripName(s));
    }
  } else if (mode == Mode::Rainbow) {
    for (int s = 0; s < 2 * LINES; s++)
      for (int i = 0; i < LEDS; i++) {
        const Rgb c = wheel(uint8_t((i + (s % LINES) * STEP) * 2 - now / 12));
        led(s, i) = {uint8_t(c.r / 3), uint8_t(c.g / 3), uint8_t(c.b / 3)};
      }
  } else {  // Cross: one horizontal and one vertical road move over the grid
    const int y = (now / 400) % LINES, x = (now / 600) % LINES;
    for (int i = 0; i < LEDS; i++) {
      led(y, i) = {0, 80, 120};
      led(LINES + x, i) = {120, 40, 0};
    }
  }
}

// --- commands ---------------------------------------------------------------------------

void store() {
  flash.putInt("a", pinA);
  flash.putInt("b", pinB);
  flash.putUShort("rev", reversed);
  flash.putBool("grb", grbOrder);
  flash.putUInt("ma", maxMa);
}

bool usablePin(int p) {
  for (int ok : {2, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27})
    if (p == ok) return true;
  return false;
}

void help() {
  Serial.println("kurye gokkusagi arti sira        animasyonlar (sira: seritler tek tek)");
  Serial.println("mavi kirmizi yesil beyaz kapat   tek renk, ya da: renk 0 0 40");
  Serial.println("pin 16 17                        yatay ve dikey zincirin sinyal pinleri");
  Serial.println("ters y2                          o seridin yonunu cevir (y1..y6, d1..d6)");
  Serial.println("duzen grb|rgb    akim 4000       renk sirasi, akim siniri (mA)");
  Serial.println("durum            sil             ayarlari goster, sifirla");
}

void status() {
  Serial.printf("pin yatay %d, dikey %d; akim %lu mA; renk sirasi %s; ters:", pinA, pinB,
                static_cast<unsigned long>(maxMa), grbOrder ? "grb" : "rgb");
  for (int s = 0; s < 2 * LINES; s++)
    if ((reversed >> s) & 1) Serial.print(" " + stripName(s));
  Serial.println();
}

constexpr uint16_t kSnake = 0b101010101010;  // y2 y4 y6 d2 d4 d6 run backwards

void command(String line) {
  line.trim();
  line.toLowerCase();
  if (line.length() == 0) return;
  int a = 0, b = 0, c = 0;
  if (line == "kurye") {
    startCouriers();
    mode = Mode::Courier;
  } else if (line == "gokkusagi") {
    mode = Mode::Rainbow;
  } else if (line == "arti") {
    mode = Mode::Cross;
  } else if (line == "sira") {
    mode = Mode::Order;
  } else if (line == "mavi" || line == "kirmizi" || line == "yesil" || line == "beyaz" || line == "kapat") {
    solid = line == "mavi" ? Rgb{0, 0, 40} : line == "kirmizi" ? Rgb{40, 0, 0}
          : line == "yesil" ? Rgb{0, 40, 0} : line == "beyaz" ? Rgb{40, 40, 40} : Rgb{0, 0, 0};
    mode = Mode::Solid;
  } else if (sscanf(line.c_str(), "renk %d %d %d", &a, &b, &c) == 3) {
    solid = {uint8_t(constrain(a, 0, 255)), uint8_t(constrain(b, 0, 255)), uint8_t(constrain(c, 0, 255))};
    mode = Mode::Solid;
  } else if (sscanf(line.c_str(), "pin %d %d", &a, &b) == 2 && usablePin(a) && usablePin(b) && a != b) {
    digitalWrite(pinA, LOW);
    digitalWrite(pinB, LOW);
    pinA = a;
    pinB = b;
    pinMode(pinA, OUTPUT);
    pinMode(pinB, OUTPUT);
    store();
  } else if (line.startsWith("ters ") && line.length() == 7 && (line[5] == 'y' || line[5] == 'd') &&
             line[6] >= '1' && line[6] <= '6') {
    reversed ^= 1 << ((line[5] == 'd' ? LINES : 0) + (line[6] - '1'));
    store();
  } else if (line == "duzen grb" || line == "duzen rgb") {
    grbOrder = line.endsWith("grb");
    store();
  } else if (sscanf(line.c_str(), "akim %d", &a) == 1 && a >= 1200 && a <= 20000) {
    maxMa = a;
    store();
  } else if (line == "sil") {
    flash.clear();
    pinA = 16, pinB = 17, reversed = kSnake, grbOrder = true, maxMa = 4000;
    pinMode(pinA, OUTPUT);
    pinMode(pinB, OUTPUT);
  } else if (line == "durum") {
    status();
    return;
  } else {
    help();
    return;
  }
  Serial.println("ok");
}

}  // namespace

void setup() {
  Serial.begin(115200);
  flash.begin("chain", false);
  pinA = flash.getInt("a", 16);
  pinB = flash.getInt("b", 17);
  reversed = flash.getUShort("rev", kSnake);
  grbOrder = flash.getBool("grb", true);
  maxMa = flash.getUInt("ma", 4000);
  pinMode(pinA, OUTPUT);
  pinMode(pinB, OUTPUT);
  startCouriers();
  Serial.println("LED zincir testi: 6 yatay + 6 dikey, her zincir 516 LED. `yardim` yaz.");
  status();
}

void loop() {
  static String line;
  while (Serial.available() > 0) {
    const char ch = Serial.read();
    if (ch == '\n' || ch == '\r') {
      command(line);
      line = "";
    } else if (line.length() < 40) {
      line += ch;
    }
  }
  draw(millis());
  send();
  delay(10);
}
