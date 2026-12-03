// LED grid test: 6 horizontal and 6 vertical strips of 86 WS2812B LEDs, one data pin each.
// The pins do not have to be known: the command `kur` lights one pin after the other and
// you type the name of the strip that is lit. The mapping is kept in flash.
//
// Strip names: y1..y6 horizontal (top to bottom), d1..d6 vertical (left to right).
// Serial monitor: 115200 baud. Type `yardim` for the commands.

#include <Arduino.h>
#include <Preferences.h>

#include "soc/gpio_reg.h"

namespace {

constexpr int STRIPS = 12;
constexpr int LEDS = 86;
constexpr uint8_t PINS[] = {2, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};
constexpr int PIN_COUNT = sizeof(PINS);

struct Rgb {
  uint8_t r, g, b;
};

enum class Mode : uint8_t { Solid, Setup, Order, Rainbow, Cross };

Preferences flash;
int8_t stripPin[STRIPS];  // -1: not known yet
bool reversed[STRIPS];
bool grbOrder = true;
uint32_t maxMa = 4000;  // the whole grid; raise only if the 5 V supply can give more

Mode mode = Mode::Solid;
Rgb solid = {0, 0, 40};
int setupIndex = 0;

Rgb canvas[STRIPS][LEDS];

// --- output: all pins at the same time, each with its own colours --------------------

struct Output {
  uint8_t pin;
  const Rgb* pixels;
};

uint32_t zeroLow[LEDS * 24], zeroHigh[LEDS * 24];
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;

void IRAM_ATTR clockOut(uint32_t allLow, uint32_t allHigh) {
  portENTER_CRITICAL(&mux);
  uint32_t start = ESP.getCycleCount() - 300;
  for (int i = 0; i < LEDS * 24; i++) {
    const uint32_t zl = zeroLow[i], zh = zeroHigh[i];
    while (ESP.getCycleCount() - start < 300) {}  // 1.25 us per bit at 240 MHz
    start = ESP.getCycleCount();
    REG_WRITE(GPIO_OUT_W1TS_REG, allLow);
    REG_WRITE(GPIO_OUT1_W1TS_REG, allHigh);
    while (ESP.getCycleCount() - start < 84) {}  // a 0 ends here (0.35 us)
    REG_WRITE(GPIO_OUT_W1TC_REG, zl);
    REG_WRITE(GPIO_OUT1_W1TC_REG, zh);
    while (ESP.getCycleCount() - start < 168) {}  // a 1 ends here (0.7 us)
    REG_WRITE(GPIO_OUT_W1TC_REG, allLow);
    REG_WRITE(GPIO_OUT1_W1TC_REG, allHigh);
  }
  portEXIT_CRITICAL(&mux);
}

void send(const Output* outs, int count) {
  // Power limit: 20 mA per colour at 255 and 1 mA per LED that is off.
  uint32_t sum = 0;
  for (int o = 0; o < count; o++)
    for (int i = 0; i < LEDS; i++) sum += outs[o].pixels[i].r + outs[o].pixels[i].g + outs[o].pixels[i].b;
  const float lit = sum * 20.0f / 255.0f;
  const float idle = count * LEDS * 1.0f;
  float f = 1.0f;
  if (lit > 0 && lit + idle > maxMa) f = maxMa > idle ? (maxMa - idle) / lit : 0.0f;

  uint32_t allLow = 0, allHigh = 0;
  memset(zeroLow, 0, sizeof(zeroLow));
  memset(zeroHigh, 0, sizeof(zeroHigh));
  for (int o = 0; o < count; o++) {
    const uint8_t pin = outs[o].pin;
    const uint32_t low = pin < 32 ? 1UL << pin : 0;
    const uint32_t high = pin < 32 ? 0 : 1UL << (pin - 32);
    allLow |= low;
    allHigh |= high;
    for (int i = 0; i < LEDS; i++) {
      const Rgb c = outs[o].pixels[i];
      const uint8_t r = c.r * f, g = c.g * f, b = c.b * f;
      const uint32_t word = grbOrder ? (uint32_t(g) << 16 | uint32_t(r) << 8 | b)
                                     : (uint32_t(r) << 16 | uint32_t(g) << 8 | b);
      for (int bit = 0; bit < 24; bit++) {
        if (word & (0x800000UL >> bit)) continue;
        zeroLow[i * 24 + bit] |= low;
        zeroHigh[i * 24 + bit] |= high;
      }
    }
  }
  clockOut(allLow, allHigh);
  delayMicroseconds(300);  // the strips take the colours over
}

// --- mapping ------------------------------------------------------------------------

String stripName(int s) { return String(s < 6 ? "y" : "d") + (s % 6 + 1); }

int stripFromName(const String& n) {
  if (n.length() != 2 || (n[0] != 'y' && n[0] != 'd') || n[1] < '1' || n[1] > '6') return -1;
  return (n[0] == 'y' ? 0 : 6) + (n[1] - '1');
}

int mappedCount() {
  int n = 0;
  for (int s = 0; s < STRIPS; s++) n += stripPin[s] >= 0;
  return n;
}

void store() {
  flash.putBytes("pins", stripPin, sizeof(stripPin));
  flash.putBytes("rev", reversed, sizeof(reversed));
  flash.putBool("grb", grbOrder);
  flash.putUInt("ma", maxMa);
}

void assign(int strip, int pin) {
  for (int s = 0; s < STRIPS; s++)
    if (stripPin[s] == pin) stripPin[s] = -1;  // one strip per pin
  stripPin[strip] = pin;
  store();
}

void printMap() {
  Serial.println("serit  pin   yon");
  for (int s = 0; s < STRIPS; s++) {
    Serial.printf("%-5s  %-4s  %s\n", stripName(s).c_str(), stripPin[s] < 0 ? "?" : String(stripPin[s]).c_str(),
                  reversed[s] ? "ters" : "duz");
  }
  Serial.printf("%d/12 serit tanimli, akim siniri %lu mA, renk sirasi %s\n", mappedCount(),
                static_cast<unsigned long>(maxMa), grbOrder ? "grb" : "rgb");
}

// --- pictures -----------------------------------------------------------------------

Rgb wheel(uint8_t p) {
  if (p < 85) return {uint8_t(255 - p * 3), uint8_t(p * 3), 0};
  if (p < 170) return {0, uint8_t(255 - (p - 85) * 3), uint8_t((p - 85) * 3)};
  return {uint8_t((p - 170) * 3), 0, uint8_t(255 - (p - 170) * 3)};
}

/** LED `i` of a strip, counted from the left (horizontal) or from the top (vertical). */
void put(int strip, int i, Rgb c) { canvas[strip][reversed[strip] ? LEDS - 1 - i : i] = c; }

void draw(uint32_t now) {
  memset(canvas, 0, sizeof(canvas));
  if (mode == Mode::Order) {
    // One strip after the other: y1..y6, then d1..d6. The first LED (left / top) is red.
    const int s = (now / 1500) % STRIPS;
    for (int i = 0; i < LEDS; i++) put(s, i, {0, 60, 0});
    for (int i = 0; i < 4; i++) put(s, i, {120, 0, 0});
    static int said = -1;
    if (said != s) Serial.printf("su an: %s (pin %d)\n", stripName(s).c_str(), stripPin[s]), said = s;
  } else if (mode == Mode::Rainbow) {
    // A diagonal rainbow over the whole grid: strip k lies at 17 * k of the 85 positions.
    for (int s = 0; s < STRIPS; s++)
      for (int i = 0; i < LEDS; i++) {
        const int across = (s % 6) * (LEDS - 1) / 5;
        const Rgb c = wheel(uint8_t((i + across) * 2 - now / 12));
        put(s, i, {uint8_t(c.r / 3), uint8_t(c.g / 3), uint8_t(c.b / 3)});
      }
  } else if (mode == Mode::Cross) {
    // One horizontal and one vertical line move over the grid.
    const int y = (now / 400) % 6, x = (now / 600) % 6;
    for (int i = 0; i < LEDS; i++) {
      put(y, i, {0, 80, 120});
      put(6 + x, i, {120, 40, 0});
    }
  } else {
    for (int s = 0; s < STRIPS; s++)
      for (int i = 0; i < LEDS; i++) canvas[s][i] = solid;
  }
}

void show(uint32_t now) {
  static Rgb plain[LEDS], blank[LEDS];
  Output outs[PIN_COUNT];
  int n = 0;
  if (mode == Mode::Setup) {
    for (int i = 0; i < LEDS; i++) plain[i] = i < 4 ? Rgb{120, 0, 0} : Rgb{0, 60, 0};
    for (int p = 0; p < PIN_COUNT; p++) outs[n++] = {PINS[p], p == setupIndex ? plain : blank};
  } else if (mode == Mode::Solid) {
    // A solid colour goes to every pin, also before anything is mapped.
    for (int i = 0; i < LEDS; i++) plain[i] = solid;
    for (int p = 0; p < PIN_COUNT; p++) outs[n++] = {PINS[p], plain};
  } else {
    draw(now);
    for (int s = 0; s < STRIPS; s++)
      if (stripPin[s] >= 0) outs[n++] = {uint8_t(stripPin[s]), canvas[s]};
  }
  send(outs, n);
}

// --- commands -----------------------------------------------------------------------

void help() {
  Serial.println(
      "kur                 serit-pin eslemesi: yanan seridin adini yaz (y1..y6, d1..d6), yoksa -\n"
      "                    (setup: geri = onceki pin, bitir = cik)\n"
      "ayarla y1 16        eslemeyi elle yaz\n"
      "harita              eslemeyi goster\n"
      "ters y1             o seridin yonunu cevir\n"
      "sira                seritleri sirayla yak (ilk LED'ler kirmizi)\n"
      "gokkusagi           renkli dalga\n"
      "arti                yatay ve dikey cizgi taramasi\n"
      "mavi kirmizi yesil beyaz kapat    ya da: renk 0 0 40\n"
      "duzen grb|rgb       kirmizi yesil gorunuyorsa degistir\n"
      "akim 4000           akim siniri (mA)\n"
      "sil                 eslemeyi sil");
}

void promptSetup() {
  if (setupIndex >= PIN_COUNT) {
    mode = mappedCount() > 0 ? Mode::Order : Mode::Solid;
    Serial.println("kurulum bitti");
    printMap();
    return;
  }
  Serial.printf("pin %d yaniyor. Hangi serit? (y1..y6, d1..d6, yoksa -)\n", PINS[setupIndex]);
}

void command(String line) {
  line.trim();
  line.toLowerCase();
  if (line.length() == 0) return;

  if (mode == Mode::Setup) {
    const int s = stripFromName(line);
    if (s >= 0) {
      assign(s, PINS[setupIndex]);
      Serial.printf("%s = pin %d\n", line.c_str(), PINS[setupIndex]);
      setupIndex++;
    } else if (line == "-") {
      setupIndex++;
    } else if (line == "geri" && setupIndex > 0) {
      setupIndex--;
    } else if (line == "bitir") {
      setupIndex = PIN_COUNT;
    } else {
      Serial.println("y1..y6, d1..d6, -, geri ya da bitir yaz");
    }
    promptSetup();
    return;
  }

  int a = 0, b = 0, c = 0;
  char name[8] = {0};
  if (line == "kur") {
    mode = Mode::Setup;
    setupIndex = 0;
    promptSetup();
  } else if (line == "harita") {
    printMap();
  } else if (sscanf(line.c_str(), "ayarla %7s %d", name, &a) == 2 && stripFromName(name) >= 0) {
    bool usable = false;
    for (uint8_t p : PINS) usable |= p == a;
    if (!usable) {
      Serial.println("bu pin kullanilamaz");
      return;
    }
    assign(stripFromName(name), a);
    printMap();
  } else if (line.startsWith("ters ") && stripFromName(line.substring(5)) >= 0) {
    const int s = stripFromName(line.substring(5));
    reversed[s] = !reversed[s];
    store();
    Serial.println(reversed[s] ? "ters" : "duz");
  } else if (line == "sira" || line == "gokkusagi" || line == "arti") {
    if (mappedCount() == 0) {
      Serial.println("once `kur` ile seritleri tanit");
      return;
    }
    mode = line == "sira" ? Mode::Order : line == "arti" ? Mode::Cross : Mode::Rainbow;
    Serial.println("ok");
  } else if (line == "mavi" || line == "kirmizi" || line == "yesil" || line == "beyaz" || line == "kapat") {
    solid = line == "mavi" ? Rgb{0, 0, 40} : line == "kirmizi" ? Rgb{40, 0, 0}
          : line == "yesil" ? Rgb{0, 40, 0} : line == "beyaz" ? Rgb{40, 40, 40} : Rgb{0, 0, 0};
    mode = Mode::Solid;
    Serial.println("ok");
  } else if (sscanf(line.c_str(), "renk %d %d %d", &a, &b, &c) == 3) {
    solid = {uint8_t(constrain(a, 0, 255)), uint8_t(constrain(b, 0, 255)), uint8_t(constrain(c, 0, 255))};
    mode = Mode::Solid;
    Serial.println("ok");
  } else if (line == "duzen grb" || line == "duzen rgb") {
    grbOrder = line.endsWith("grb");
    store();
    Serial.println("ok");
  } else if (sscanf(line.c_str(), "akim %d", &a) == 1 && a >= 500 && a <= 20000) {
    maxMa = a;
    store();
    Serial.println("ok");
  } else if (line == "sil") {
    flash.clear();
    for (int s = 0; s < STRIPS; s++) stripPin[s] = -1, reversed[s] = false;
    mode = Mode::Solid;
    Serial.println("esleme silindi");
  } else {
    help();
  }
}

}  // namespace

void setup() {
  Serial.begin(115200);
  for (uint8_t p : PINS) {
    pinMode(p, OUTPUT);
    digitalWrite(p, LOW);
  }
  for (int s = 0; s < STRIPS; s++) stripPin[s] = -1, reversed[s] = false;
  flash.begin("grid", false);
  if (flash.getBytesLength("pins") == sizeof(stripPin)) flash.getBytes("pins", stripPin, sizeof(stripPin));
  if (flash.getBytesLength("rev") == sizeof(reversed)) flash.getBytes("rev", reversed, sizeof(reversed));
  grbOrder = flash.getBool("grb", true);
  maxMa = flash.getUInt("ma", 4000);
  if (mappedCount() == STRIPS) mode = Mode::Rainbow;
  Serial.println("\nLED izgara testi: 6 yatay + 6 dikey, 86 LED. `yardim` yaz, kurulum icin `kur`.");
  printMap();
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
  show(millis());
  delay(15);
}
