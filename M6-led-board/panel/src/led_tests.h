// LED testleri (tahta_testi programindan). main.cpp icinde, isimsiz namespace'te eklenir.
#pragma once

struct Strip {
  const char* name;
  uint8_t chain;
  uint16_t first, last;
};
// Yataylar ustten alta, dikeyler soldan saga (handoff belgesi, bolum 3).
const Strip STRIPS[12] = {
    {"Satır 1 (en üst)", 0, 437, 523}, {"Satır 2", 0, 350, 436}, {"Satır 3", 0, 263, 349},
    {"Satır 4", 0, 174, 262},          {"Satır 5", 0, 87, 173},  {"Satır 6 (en alt)", 0, 0, 86},
    {"Sütun 1 (en sol)", 1, 0, 85},    {"Sütun 2", 1, 86, 173},  {"Sütun 3", 1, 174, 261},
    {"Sütun 4", 1, 262, 349},          {"Sütun 5", 1, 350, 437}, {"Sütun 6 (en sağ)", 1, 438, 525},
};

// Bir zincirde ardisik iki seridin siniri: onceki seridin son LED'i.
struct Edge {
  uint8_t chain;
  uint16_t last;
};
const Edge EDGES[10] = {{0, 86}, {0, 173}, {0, 262}, {0, 349}, {0, 436},
                        {1, 85}, {1, 173}, {1, 261}, {1, 349}, {1, 437}};

constexpr int TEST_COUNT = 10;
constexpr int T_PROBE = 9;
const uint16_t TEST_STEPS[TEST_COUNT] = {4, 1, 12, 1, 60, 36, 1, 1050, 10, MAX_CHAIN};
const uint16_t TEST_STEP_MS[TEST_COUNT] = {3000, 1000, 2500, 1000, 1500, 800, 1000, 60, 1000, 1000};

int test = -1;  // -1: test kapali
int testStep = 0;
bool testPaused = false;
uint8_t probeChain = 1;
uint32_t testChanged = 0;

void testGo(int step) {
  testStep = (step + TEST_STEPS[test]) % TEST_STEPS[test];
  testChanged = millis();
}

void testStart(int t) {
  test = t;
  testPaused = t == 8 || t == T_PROBE;  // sinir ve tek LED testi elle ilerler
  testGo(t == T_PROBE ? 83 : 0);
}

uint16_t chainLed(uint8_t chain, uint16_t index) { return (chain ? kChainLeds[0] : 0) + index; }

Rgb dim(Rgb c, float k) { return {uint8_t(c.r * k), uint8_t(c.g * k), uint8_t(c.b * k)}; }

Rgb rainbow(float x) {  // 0 kirmizi .. 1 mor
  const float h = constrain(x, 0.0f, 1.0f) * 4.6f;
  const int i = int(h);
  const uint8_t up = 255 * (h - i), down = 255 - up;
  switch (i) {
    case 0: return {255, up, 0};
    case 1: return {down, 255, 0};
    case 2: return {0, 255, up};
    case 3: return {0, down, 255};
    default: return {up, 0, 255};
  }
}

bool isNodeLed(uint16_t i, int r, int c) {
  if (kLeds[i].segment >= 0) return false;
  return fabsf(ledU(i) * 5 - c) <= 0.1f && fabsf(ledV(i) * 5 - r) <= 0.1f;
}

void drawTest(uint32_t now) {
  if (!testPaused && TEST_STEPS[test] > 1 && now - testChanged >= TEST_STEP_MS[test]) testGo(testStep + 1);
  memset(frame, 0, sizeof(frame));
  const Rgb red{255, 0, 0}, green{0, 255, 0}, blue{0, 0, 255}, white{255, 255, 255};
  switch (test) {
    case 0: {
      const Rgb c[4] = {red, green, blue, white};
      for (Rgb& p : frame) p = c[testStep];
      break;
    }
    case 1:
      for (uint16_t i = 0; i < kLedCount; i++) frame[i] = kLeds[i].chain ? blue : red;
      break;
    case 2: {
      const Strip& s = STRIPS[testStep];
      for (uint16_t k = s.first; k <= s.last; k++)
        frame[chainLed(s.chain, k)] = k < s.first + 5 ? green : k > s.last - 5 ? red : dim(white, 0.25f);
      break;
    }
    case 3:
      for (uint16_t i = 0; i < kLedCount; i++)
        for (int n = 0; n < 12; n++) {
          const Strip& s = STRIPS[n];
          if (kLeds[i].chain == s.chain && kLeds[i].index >= s.first && kLeds[i].index <= s.last)
            frame[i] = rainbow(n < 6 ? ledU(i) : ledV(i));
        }
      break;
    case 4: {
      const auto& s = kSegments[testStep];
      for (uint8_t k = 0; k < s.count; k++) {
        const int fromA = s.reversed ? s.count - 1 - k : k;
        frame[s.first + k] = fromA < 3 ? red : fromA >= s.count - 3 ? blue : dim(white, 0.3f);
      }
      break;
    }
    case 5:
      for (uint16_t i = 0; i < kLedCount; i++)
        if (isNodeLed(i, testStep / 6, testStep % 6)) frame[i] = white;
      break;
    case 6:
      for (uint16_t i = 0; i < kLedCount; i++)
        if (kLeds[i].store >= 0) frame[i] = TEAM[kLeds[i].store & 3];
      break;
    case 7:
      frame[testStep] = white;
      if (testStep > 0) frame[testStep - 1] = dim(white, 0.2f);
      break;
    case 8: {
      const Edge& e = EDGES[testStep];
      const Rgb c[4] = {red, green, blue, white};
      for (int k = 0; k < 4; k++) frame[chainLed(e.chain, e.last - 1 + k)] = c[k];
      break;
    }
    default:
      if (testStep < kChainLeds[probeChain]) frame[chainLed(probeChain, testStep)] = white;
  }
}

/** Panelde gosterilen: su an tahtada ne yanmali. */
void testLabel(char* out, size_t n) {
  out[0] = 0;
  const int s = testStep;
  switch (test) {
    case 0: {
      const char* const c[4] = {"Kırmızı", "Yeşil", "Mavi", "Beyaz"};
      snprintf(out, n, "Tüm LED'ler: %s", c[s]);
      break;
    }
    case 1: snprintf(out, n, "Yataylar (GPIO16) kırmızı, dikeyler (GPIO17) mavi"); break;
    case 2: snprintf(out, n, "%s: zincir %c, LED %d-%d", STRIPS[s].name, 'A' + STRIPS[s].chain,
                     STRIPS[s].first, STRIPS[s].last); break;
    case 3: snprintf(out, n, "Her şerit soldan sağa / yukarıdan aşağı kırmızıdan mora"); break;
    case 4:
      if (s < 30) snprintf(out, n, "Yol %d = h_%d_%d", s, s / 5, s % 5);
      else snprintf(out, n, "Yol %d = v_%d_%d", s, (s - 30) / 6, (s - 30) % 6);
      break;
    case 5: snprintf(out, n, "Kavşak: satır %d, sütun %d", s / 6 + 1, s % 6 + 1); break;
    case 6: snprintf(out, n, "Sol üst mavi, sağ üst yeşil, sol alt mor, sağ alt sarı"); break;
    case 7: snprintf(out, n, "Zincir %c, LED %d", 'A' + kLeds[s].chain, kLeds[s].index); break;
    case 8: snprintf(out, n, "Zincir %c: kırmızı %d, yeşil %d | mavi %d, beyaz %d", 'A' + EDGES[s].chain,
                     EDGES[s].last - 1, EDGES[s].last, EDGES[s].last + 1, EDGES[s].last + 2); break;
    case 9: snprintf(out, n, "Zincir %c, LED %d%s", 'A' + probeChain, s,
                     s < kChainLeds[probeChain] ? "" : " (bu zincirde yok)"); break;
  }
}
