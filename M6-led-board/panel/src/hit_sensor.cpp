#include "hit_sensor.h"

#include <Preferences.h>
#include <Wire.h>
#include <math.h>

namespace hits {

namespace {

constexpr int SDA_PIN = 21, SCL_PIN = 22;
// Köşelere giden uzun kablolarda 400 kHz'te okumaların üçte biri bozuldu: 100 kHz.
// 100 kHz'te iki sensörü okumak ~3,5 ms sürer, bu yüzden 250 Hz.
constexpr uint32_t I2C_HZ = 100000;
constexpr uint32_t PERIOD_MS = 4;  // 250 Hz
constexpr uint32_t I2C_TIMEOUT_MS = 4;  // 14 bayt 100 kHz'te ~1,6 ms; takılan sensör döngüyü durdurmasın
constexpr int HZ = 1000 / PERIOD_MS;
constexpr float DT = PERIOD_MS / 1000.0f;
constexpr int WINDOW = 60 / PERIOD_MS;        // bir vuruşun ölçüldüğü süre: 60 ms
constexpr int TILT_SAMPLES = 24 / PERIOD_MS;  // ilk eğilme: 24 ms
constexpr int LOCKOUT = 350 / PERIOD_MS;      // vuruştan sonra 350 ms bekle: bir vuruş bir olay
constexpr int LEARN = 2 * HZ;                 // açılışta 2 sn yalnız oda gürültüsü öğrenilir
constexpr int RETRY = HZ;                     // cevap vermeyen sensörü 1 sn'de bir yeniden dene
constexpr int FAILS_TO_LOSE = HZ / 20;
constexpr int STUCK = HZ / 2;                 // değer 0,5 sn hiç oynamadan kaymış durursa: vuruş değil
constexpr float STUCK_G = 0.15f;              // "oynamıyor" sayılan fark (g)
constexpr int RESET_WAIT = 100 / PERIOD_MS;   // çip sıfırlandıktan sonra 100 ms beklenir
constexpr int SETTLE = HZ / 2;                // yeni kurulan sensör 0,5 sn yalnız ortalamasını öğrenir
constexpr int CHECK_EVERY = HZ;               // çipteki ayar saniyede bir geri okunur
constexpr float UNRELIABLE_PCT = 3.0f;  // bir saniyede bundan çok hatalı okuma: o saniye kötü sayılır
constexpr int TRUST_SECONDS = 10;       // art arda bu kadar iyi saniye geçiren sensöre güvenilir
// Vuruş sayılan en küçük tepe. 26 Aralık ölçümü: tahtaya dokunma 0,07-0,28 g, belirgin vuruş 0,39-0,66 g.
constexpr float MIN_HIT_G = 0.30f;
constexpr float STANDARD_G = 1.0f;  // güç 5 olan vuruşun tepe değeri; her iki katı +2
constexpr int FEATURES = 9;
constexpr int MAX_CAL = 120;
constexpr uint8_t CAL_VERSION = 1;

// Sensörlerin tahtadaki yeri (u batı→doğu, v kuzey→güney).
constexpr float SENSOR_U[kSensors] = {1, 0}, SENSOR_V[kSensors] = {0, 1};

// MPU-6050 yazmaçları
constexpr uint8_t R_SMPLRT_DIV = 0x19, R_CONFIG = 0x1A, R_GYRO_CONFIG = 0x1B, R_ACCEL_CONFIG = 0x1C,
                  R_ACCEL_CONFIG2 = 0x1D,  // yalnız MPU-6500 ailesi: ivmenin süzgeci
                  R_ACCEL_OUT = 0x3B, R_PWR_MGMT_1 = 0x6B, R_WHO_AM_I = 0x75;
constexpr float G_PER_COUNT = 1.0f / 4096.0f;  // ±8 g
constexpr float DPS_PER_COUNT = 1.0f / 65.5f;  // ±500 °/sn

struct Sensor {
  bool ok = false, started = false;
  uint8_t whoAmI = 0;
  int retryIn = 0, fails = 0;
  int resetting = 0;  // > 0: sıfırlandı, ayarların yazılmasına kalan örnek
  int settle = 0;     // > 0: ortalama öğreniliyor, vuruş aranmaz
  int checkIn = CHECK_EVERY;
  uint32_t noAnswer = 0, timeouts = 0, garbage = 0, configLost = 0;
  int secReads = 0, secBad = 0;
  float badPct = 0;
  int goodSeconds = 0;
  float a[3] = {}, g[3] = {}, temp = 0;
  float mean[3] = {}, gbias[3] = {};
  float noise = 0.01f;
  float mag = 0, gd[3] = {};
  float last[3] = {};  // son üç ham sarsıntı: ortancası tek örneklik sıçramayı atar
  float levelHold = 0;
  float still[3] = {};  // kaymış değerin sabit kalıp kalmadığı buna göre ölçülür
  int stillFor = 0;
};

bool trusted(const Sensor& s) { return s.ok && s.goodSeconds >= TRUST_SECONDS; }

struct Window {
  float peak, energy, tilt[3];
  int onset;
};

struct CalSample {
  uint8_t target;
  float f[FEATURES];
};

SemaphoreHandle_t lock;
Sensor sens[kSensors];
Settings cfg{6.0f, 0.05f, false};
bool restart = false, scan = false;
volatile uint32_t muteUntil = 0;
bool isMuted() { return int32_t(millis() - muteUntil) < 0; }

int learnLeft = LEARN, lockout = 0, windowPos = -1;
Window win[kSensors];

Hit hist[kHistory];
int histCount = 0;
uint32_t nextId = 1, lastTaken = 0;

CalSample cal[MAX_CAL];
int calCount = 0;
int targetIdx = -1;
bool calDirty = false, cfgDirty = false;

uint32_t samples = 0, rateAt = 0;
float rate = 0;

Preferences prefs;

struct Guard {
  Guard() { xSemaphoreTake(lock, portMAX_DELAY); }
  ~Guard() { xSemaphoreGive(lock); }
};

uint8_t addrOf(int i) { return (i == 0) != cfg.swap ? 0x68 : 0x69; }
float targetU(int t) { return (t % 3 + 0.5f) / 3.0f; }
float targetV(int t) { return (t / 3 + 0.5f) / 3.0f; }
float threshold(const Sensor& s) { return fmaxf(cfg.minG, cfg.sensitivity * s.noise); }

// --- I2C -------------------------------------------------------------------------------

bool writeReg(uint8_t addr, uint8_t reg, uint8_t value) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool readRegs(uint8_t addr, uint8_t reg, uint8_t* out, int n) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(int(addr), n) != n) return false;
  for (int k = 0; k < n; k++) out[k] = Wire.read();
  return true;
}

// MPU-6500 ailesi ivmenin süzgecini ayrı yazmaçta tutar; MPU-6050'de bu yazmaç yoktur.
bool is6500(uint8_t id) { return id == 0x70 || id == 0x71 || id == 0x73 || id == 0x75; }

// R_SMPLRT_DIV'den başlayan ayarlar: 1 kHz iç hız, ~184 Hz süzgeç, ±500 °/sn, ±8 g, ivme ~184 Hz.
constexpr uint8_t CONFIG[5] = {0, 0x01, 1 << 3, 2 << 3, 0x01};
int configCount(int i) { return is6500(sens[i].whoAmI) ? 5 : 4; }

/** Yazar ve geri okur: bozuk hatta yazma "tamam" dönüp çipte yanlış değer bırakabilir. */
bool writeChecked(uint8_t addr, uint8_t reg, uint8_t value) {
  for (int attempt = 0; attempt < 5; attempt++) {
    uint8_t back = 0;
    if (writeReg(addr, reg, value) && readRegs(addr, reg, &back, 1) && back == value) return true;
  }
  return false;
}

/** Çipteki ayar değişmiş mi? Okuma hatası "değişmiş" sayılmaz; art arda iki okuma aynı yanlışı göstermeli. */
bool configChanged(int i) {
  uint8_t b[2][5];
  const int n = configCount(i);
  for (auto& r : b)
    if (!readRegs(addrOf(i), R_SMPLRT_DIV, r, n) || memcmp(r, CONFIG, n) == 0) return false;
  return memcmp(b[0], b[1], n) == 0;
}

/** Sensörü bulur ve sıfırlar. Ayarlar RESET_WAIT sonra configure() ile yazılır: beklerken
 *  diğer sensör okunmaya devam eder. */
bool resetSensor(int i) {
  Sensor& s = sens[i];
  const uint8_t ad = addrOf(i);
  s.ok = false;
  s.started = false;
  s.fails = 0;
  s.resetting = 0;
  s.badPct = 0;
  s.goodSeconds = 0;
  s.secReads = s.secBad = 0;
  uint8_t id = 0;
  if (!readRegs(ad, R_WHO_AM_I, &id, 1)) {
    s.whoAmI = 0;
    return false;
  }
  s.whoAmI = id;  // AD0 3,3 V'ta olsa da çoğu çip 0x68 döner; benzerleri farklı döner
  if (id == 0x00 || id == 0xFF) return false;
  if (!writeReg(ad, R_PWR_MGMT_1, 0x80)) return false;  // önceki ayarlar kalmasın
  s.resetting = RESET_WAIT;
  return true;
}

/** Uyandırır (saat X jiroskobundan), ayarları yazar ve geri okuyup doğrular. */
bool configure(int i) {
  Sensor& s = sens[i];
  s.resetting = 0;
  s.ok = false;
  bool done = writeChecked(addrOf(i), R_PWR_MGMT_1, 0x01);
  for (int k = 0; k < configCount(i) && done; k++) done = writeChecked(addrOf(i), R_SMPLRT_DIV + k, CONFIG[k]);
  s.ok = done;
  s.settle = SETTLE;
  s.checkIn = CHECK_EVERY;
  return s.ok;
}

struct Raw {
  float a[3], g[3], temp;
};

bool readSensor(int i, Raw& r) {
  Sensor& s = sens[i];
  uint8_t b[14];
  if (++s.secReads >= HZ) {
    s.badPct = 100.0f * s.secBad / s.secReads;
    s.goodSeconds = s.badPct <= UNRELIABLE_PCT ? min(s.goodSeconds + 1, TRUST_SECONDS) : 0;
    s.secReads = s.secBad = 0;
  }
  const uint32_t t0 = micros();
  if (!readRegs(addrOf(i), R_ACCEL_OUT, b, 14)) {
    s.secBad++;
    // Cevap yoksa hat hemen döner; zaman aşımı hattın takılı kaldığını gösterir.
    if (micros() - t0 >= (I2C_TIMEOUT_MS - 1) * 1000) s.timeouts++;
    else s.noAnswer++;
    if (++s.fails >= FAILS_TO_LOSE) {
      s.ok = false;
      s.retryIn = RETRY;
    }
    return false;
  }
  // Hat bozulunca baytlar 0x00 (SDA aşağıda) ya da 0xFF (SDA yukarıda) gelir. Tek bir
  // 0x0000 / 0xFFFF bozukluk değildir: duran jiroskop sıfırın çevresinde gezer. İkisi birdense atılır.
  int suspect = 0;
  for (int k = 0; k < 14; k += 2) {
    const uint16_t w = uint16_t(b[k]) << 8 | b[k + 1];
    suspect += w == 0x0000 || w == 0xFFFF;
  }
  if (suspect >= 2) {
    s.garbage++;
    s.secBad++;
    return false;
  }
  s.fails = 0;
  auto be = [&](int k) { return float(int16_t(uint16_t(b[k]) << 8 | b[k + 1])); };
  for (int k = 0; k < 3; k++) {
    r.a[k] = be(k * 2) * G_PER_COUNT;
    r.g[k] = be(8 + k * 2) * DPS_PER_COUNT;
  }
  // MPU-6050: /340 + 36,53. MPU-6500 ve benzerleri (kimlik 0x70): /333,87 + 21.
  r.temp = s.whoAmI == 0x68 || s.whoAmI == 0x98 ? be(6) / 340.0f + 36.53f : be(6) / 333.87f + 21.0f;
  return true;
}

// --- yer bulma -------------------------------------------------------------------------

float norm3(const float* v) { return sqrtf(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); }

/** Vuruşun parmak izi: gücünden bağımsız, yalnız yerine bağlı olması beklenen sayılar. */
void features(float f[FEATURES]) {
  const Window &a = win[0], &b = win[1];
  f[0] = 0.5f * logf((a.energy + 1e-6f) / (b.energy + 1e-6f));  // genlik oranı (ln)
  const float ga = norm3(a.tilt), gb = norm3(b.tilt), sum = ga + gb + 1e-3f;
  for (int k = 0; k < 3; k++) {
    f[1 + k] = 2.0f * a.tilt[k] / sum;  // ilk eğilmenin yönü, işaretiyle
    f[4 + k] = 2.0f * b.tilt[k] / sum;
  }
  f[7] = 0.5f * logf((ga + 1e-3f) / (gb + 1e-3f));
  f[8] = a.onset >= 0 && b.onset >= 0 ? 0.3f * float(a.onset - b.onset) : 0.0f;  // varış farkı
}

void locate(Hit& h, const float f[FEATURES], bool both) {
  h.calibrated = false;
  if (!both) {  // tek sensörle yer bulunamaz
    h.u = h.v = 0.5f;
    h.confidence = 0;
    return;
  }
  bool seen[kTargets] = {};
  int distinct = 0;
  for (int n = 0; n < calCount; n++)
    if (!seen[cal[n].target]) seen[cal[n].target] = true, distinct++;

  if (calCount >= 3 && distinct >= 2) {
    // En yakın 4 kaydın ağırlıklı ortalaması.
    constexpr int K = 4;
    int best[K];
    float bestD[K];
    int found = 0;
    for (int n = 0; n < calCount; n++) {
      float d = 0;
      for (int k = 0; k < FEATURES; k++) d += (f[k] - cal[n].f[k]) * (f[k] - cal[n].f[k]);
      int pos;
      if (found < K) pos = found++;
      else if (d >= bestD[K - 1]) continue;
      else pos = K - 1;
      while (pos > 0 && bestD[pos - 1] > d) {
        best[pos] = best[pos - 1];
        bestD[pos] = bestD[pos - 1];
        pos--;
      }
      best[pos] = n;
      bestD[pos] = d;
    }
    float wsum = 0, u = 0, v = 0;
    for (int k = 0; k < found; k++) {
      const float w = 1.0f / (bestD[k] + 0.05f);
      wsum += w;
      u += w * targetU(cal[best[k]].target);
      v += w * targetV(cal[best[k]].target);
    }
    h.u = u / wsum;
    h.v = v / wsum;
    h.confidence = expf(-sqrtf(bestD[0]));
    h.calibrated = true;
    return;
  }

  // Kalibrasyonsuz: enerji ~ 1/uzaklık. eA/eB = dB/dA, t = dA/(dA+dB): köşegende A'dan uzaklık.
  const float ratio = (win[0].energy + 1e-6f) / (win[1].energy + 1e-6f);
  const float t = constrain(1.0f / (1.0f + ratio), 0.03f, 0.97f);
  h.u = SENSOR_U[0] + t * (SENSOR_U[1] - SENSOR_U[0]);
  h.v = SENSOR_V[0] + t * (SENSOR_V[1] - SENSOR_V[0]);
  h.confidence = 0.3f;
}

void finishHit() {
  Hit h{};
  h.id = nextId++;
  h.ms = millis();
  float peak = 0;
  for (int i = 0; i < kSensors; i++) {
    const Window& w = win[i];
    peak = fmaxf(peak, w.peak);
    h.peak[i] = w.peak;
    h.energy[i] = w.energy;
    for (int k = 0; k < 3; k++) h.tilt[i][k] = w.tilt[k];
    h.onsetMs[i] = w.onset >= 0 ? w.onset * float(PERIOD_MS) : -1;
  }
  h.strength = constrain(5.0f + 2.0f * log2f(fmaxf(peak, 1e-3f) / STANDARD_G), 0.0f, 10.0f);
  const bool both = sens[0].ok && sens[1].ok;
  float f[FEATURES];
  features(f);
  locate(h, f, both);  // kaydetmeden önce: kalibrasyonda tahminin ne kadar tuttuğu görünsün
  if (both && !(trusted(sens[0]) && trusted(sens[1]))) {  // zayıf sensörün payı yarıya iner: yer ortaya çekilir
    h.u = 0.5f + 0.5f * (h.u - 0.5f);
    h.v = 0.5f + 0.5f * (h.v - 0.5f);
    h.confidence *= 0.5f;
  }
  h.zone = min(2, int(h.v * 3)) * 3 + min(2, int(h.u * 3));

  if (targetIdx >= 0 && both) {
    if (calCount == MAX_CAL) {  // dolu: en eskiyi at
      memmove(cal, cal + 1, sizeof(CalSample) * (MAX_CAL - 1));
      calCount--;
    }
    cal[calCount].target = uint8_t(targetIdx);
    memcpy(cal[calCount].f, f, sizeof(f));
    calCount++;
    calDirty = true;
  }

  memmove(hist + 1, hist, sizeof(Hit) * (kHistory - 1));
  hist[0] = h;
  if (histCount < kHistory) histCount++;
}

// --- örnek işleme ----------------------------------------------------------------------

void process(const bool fresh[kSensors], const Raw raw[kSensors]) {
  const bool quiet = !isMuted();
  float thr[kSensors];
  for (int i = 0; i < kSensors; i++) {
    Sensor& s = sens[i];
    thr[i] = threshold(s);
    if (!s.ok || !fresh[i]) {
      s.mag = 0;
      for (float& v : s.gd) v = 0;
      continue;
    }
    memcpy(s.a, raw[i].a, sizeof(s.a));
    memcpy(s.g, raw[i].g, sizeof(s.g));
    s.temp = raw[i].temp;
    if (!s.started) {
      memcpy(s.mean, s.a, sizeof(s.a));
      memcpy(s.gbias, s.g, sizeof(s.g));
      for (float& v : s.last) v = 0;
      s.started = true;
    }
    // Yeni kurulan sensör: ilk okuma bozuksa ortalama yanlış başlar ve sahte vuruş çıkardı.
    // Bu yüzden önce 0,5 sn'nin düz ortalaması alınır.
    if (s.settle > 0) {
      const float w = 1.0f / (SETTLE - s.settle + 1);
      for (int k = 0; k < 3; k++) {
        s.mean[k] += w * (s.a[k] - s.mean[k]);
        s.gbias[k] += w * (s.g[k] - s.gbias[k]);
        s.gd[k] = 0;
      }
      s.mag = 0;
      s.settle--;
      continue;
    }
    float dyn[3];
    for (int k = 0; k < 3; k++) {
      dyn[k] = s.a[k] - s.mean[k];
      s.gd[k] = s.g[k] - s.gbias[k];
    }
    s.last[2] = s.last[1];
    s.last[1] = s.last[0];
    s.last[0] = norm3(dyn);
    const float x = s.last[0], y = s.last[1], z = s.last[2];
    s.mag = fmaxf(fminf(x, y), fminf(fmaxf(x, y), z));  // ortanca
    s.levelHold = fmaxf(s.levelHold, s.mag);
    // Değer kaymış ve öyle kalmışsa (tahta eğildi ya da hat bozulup sensörün ayarı değişti) bu bir
    // vuruş değildir; ortalama da eşik üstünde öğrenilmediği için kendiliğinden düzelmez ve
    // durmadan vuruş çıkar. Sensör baştan kurulur, ortalama yeniden öğrenilir.
    const float moved[3] = {s.a[0] - s.still[0], s.a[1] - s.still[1], s.a[2] - s.still[2]};
    if (s.mag < thr[i] || norm3(moved) > STUCK_G) {
      memcpy(s.still, s.a, sizeof(s.a));
      s.stillFor = 0;
    } else if (++s.stillFor >= STUCK) {
      s.stillFor = 0;
      s.mag = 0;
      s.ok = false;
      s.retryIn = 1;
      windowPos = -1;
      continue;
    }
    // Sakinken ortalama (yerçekimi, eğim), jiroskop kayması ve oda gürültüsü öğrenilir.
    if (quiet && windowPos < 0 && lockout == 0 && (s.mag < thr[i] || learnLeft > 0)) {
      for (int k = 0; k < 3; k++) {
        s.mean[k] += 5.0f * DT * (s.a[k] - s.mean[k]);      // ~0,2 sn
        s.gbias[k] += 2.5f * DT * (s.g[k] - s.gbias[k]);
      }
      s.noise += 2.5f * DT * (s.mag - s.noise);
    }
  }

  if (!quiet) {  // motorlar titretiyor: başlamış ölçüm de atılır
    windowPos = -1;
    return;
  }
  if (learnLeft > 0) {
    learnLeft--;
    return;
  }
  if (lockout > 0) lockout--;

  // Vuruşu yalnız güvenilen sensör başlatır. Güvenilen yoksa ikisinin birden görmesi gerekir.
  const bool anyTrusted = trusted(sens[0]) || trusted(sens[1]);
  if (windowPos < 0 && lockout == 0) {
    for (int i = 0; i < kSensors; i++)
      if (sens[i].ok && sens[i].mag > thr[i] && (trusted(sens[i]) || !anyTrusted)) windowPos = 0;
    if (windowPos == 0) memset(win, 0, sizeof(win)), win[0].onset = win[1].onset = -1;
  }
  if (windowPos < 0) return;

  for (int i = 0; i < kSensors; i++) {
    const Sensor& s = sens[i];
    Window& w = win[i];
    w.peak = fmaxf(w.peak, s.mag);
    w.energy += s.mag * s.mag;
    if (w.onset < 0 && s.mag > thr[i]) w.onset = windowPos;
    if (windowPos < TILT_SAMPLES)
      for (int k = 0; k < 3; k++) w.tilt[k] += s.gd[k] * DT;
  }
  if (++windowPos >= WINDOW) {
    const bool seen = anyTrusted || (win[0].onset >= 0 && win[1].onset >= 0);
    if (seen && fmaxf(win[0].peak, win[1].peak) >= MIN_HIT_G) {
      finishHit();
      lockout = LOCKOUT;
    }
    windowPos = -1;
  }
}

/** Kablo denemesi. Kimlik yazmacı hep aynı değeri verir: farklı gelen her değer hatta bozulmuştur. */
void runScan() {
  constexpr int N = 300;
  constexpr uint32_t SPEEDS[] = {400000, 100000, 50000, 20000};
  Serial.printf("kablo denemesi: hat bostayken SDA %d, SCL %d (ikisi de 1 olmali)\n", digitalRead(SDA_PIN),
                digitalRead(SCL_PIN));
  Wire.setTimeOut(20);
  for (const uint32_t hz : SPEEDS) {
    Wire.setClock(hz);
    for (const uint8_t ad : {uint8_t(0x68), uint8_t(0x69)}) {
      int silent = 0, wrong = 0;
      uint8_t expected = 0;
      for (int i = 0; i < kSensors; i++)
        if (addrOf(i) == ad) expected = sens[i].whoAmI;
      for (int k = 0; k < N; k++) {
        uint8_t id = 0;
        if (!readRegs(ad, R_WHO_AM_I, &id, 1)) silent++;
        else if (!expected && id != 0x00 && id != 0xFF) expected = id;
        else if (id != expected) wrong++;
      }
      Serial.printf("  %3lu kHz  0x%02X: %d okumada %d cevapsiz, %d yanlis deger\n", (unsigned long)(hz / 1000), ad,
                    N, silent, wrong);
    }
  }
  Wire.setClock(I2C_HZ);
  Wire.setTimeOut(I2C_TIMEOUT_MS);
  Serial.println("kablo denemesi bitti");
}

void task(void*) {
  Wire.begin(SDA_PIN, SCL_PIN, I2C_HZ);
  Wire.setTimeOut(I2C_TIMEOUT_MS);
  bool found[kSensors];
  for (int i = 0; i < kSensors; i++) found[i] = resetSensor(i);
  delay(RESET_WAIT * PERIOD_MS);
  for (int i = 0; i < kSensors; i++) {
    if (!found[i] || !configure(i)) sens[i].retryIn = RETRY;
    Serial.printf("MPU-6050 %s (0x%02X): %s, kimlik 0x%02X\n", i == 0 ? "sag ust" : "sol alt", addrOf(i),
                  sens[i].ok ? "bulundu" : "YOK", sens[i].whoAmI);
  }
  TickType_t wake = xTaskGetTickCount();
  for (;;) {
    if (xTaskDelayUntil(&wake, pdMS_TO_TICKS(PERIOD_MS)) == pdFALSE) {
      vTaskDelay(1);  // geride kaldık: yetişmeye çalışma, diğer işlere de zaman kalsın
      wake = xTaskGetTickCount();
    }
    bool again, scanNow;
    {
      Guard g;
      scanNow = scan;
      again = restart || scan;
      restart = scan = false;
    }
    if (scanNow) runScan();
    if (again) {
      Guard g;
      for (Sensor& s : sens) s.ok = false, s.resetting = 0, s.retryIn = 1;
      learnLeft = LEARN / 2;
      windowPos = -1;
    }
    bool fresh[kSensors] = {};
    Raw raw[kSensors];
    for (int i = 0; i < kSensors; i++) {
      Sensor& s = sens[i];
      if (s.ok && --s.checkIn <= 0) {  // saniyede bir, bir örneğin yerine
        s.checkIn = CHECK_EVERY;
        if (configChanged(i)) {
          s.configLost++;
          s.ok = false;
          s.retryIn = 1;
        }
      } else if (s.ok) {
        fresh[i] = readSensor(i, raw[i]);
      } else if (s.resetting > 0) {
        if (--s.resetting == 0) {
          if (configure(i)) Serial.printf("MPU-6050 0x%02X yeniden bulundu\n", addrOf(i));
          else s.retryIn = RETRY;
        }
      } else if (--s.retryIn <= 0) {
        s.retryIn = RETRY;
        resetSensor(i);
      }
    }
    Guard g;
    process(fresh, raw);
    samples++;
    const uint32_t now = millis();
    if (now - rateAt >= 1000) {
      rate = samples * 1000.0f / (now - rateAt);
      samples = 0;
      rateAt = now;
    }
  }
}

// --- flaş ------------------------------------------------------------------------------

void load() {
  prefs.begin("darbe", true);
  cfg.sensitivity = prefs.getFloat("hass", cfg.sensitivity);
  cfg.minG = prefs.getFloat("min", cfg.minG);
  cfg.swap = prefs.getBool("takas", cfg.swap);
  if (prefs.getUChar("kalv", 0) == CAL_VERSION) {
    const size_t bytes = prefs.getBytesLength("kal");
    if (bytes % sizeof(CalSample) == 0 && bytes <= sizeof(cal)) {
      prefs.getBytes("kal", cal, bytes);
      calCount = bytes / sizeof(CalSample);
    }
  }
  prefs.end();
}

}  // namespace

void begin() {
  lock = xSemaphoreCreateMutex();
  load();
  Serial.printf("vurus sensoru: %d kalibrasyon kaydi, hassasiyet %.1f, en kucuk esik %.2f g\n", calCount,
                cfg.sensitivity, cfg.minG);
  // Çekirdek 0: Arduino döngüsü (LED'ler) çekirdek 1'de.
  xTaskCreatePinnedToCore(task, "vurus", 6144, nullptr, 3, nullptr, 0);
}

void service() {
  static CalSample copy[MAX_CAL];
  int n = 0;
  bool saveCal, saveCfg;
  Settings c;
  {
    Guard g;
    saveCal = calDirty;
    saveCfg = cfgDirty;
    calDirty = cfgDirty = false;
    c = cfg;
    if (saveCal) {
      n = calCount;
      memcpy(copy, cal, sizeof(CalSample) * n);
    }
  }
  if (!saveCal && !saveCfg) return;
  prefs.begin("darbe", false);
  if (saveCfg) {
    prefs.putFloat("hass", c.sensitivity);
    prefs.putFloat("min", c.minG);
    prefs.putBool("takas", c.swap);
  }
  if (saveCal) {
    prefs.putUChar("kalv", CAL_VERSION);
    if (n) prefs.putBytes("kal", copy, sizeof(CalSample) * n);
    else prefs.remove("kal");
  }
  prefs.end();
}

void sensors(SensorView out[kSensors], float& sampleHz) {
  Guard g;
  for (int i = 0; i < kSensors; i++) {
    Sensor& s = sens[i];
    out[i] = {s.ok, addrOf(i), s.whoAmI, s.a[0], s.a[1], s.a[2], s.g[0], s.g[1], s.g[2],
              s.temp, s.levelHold, threshold(s), s.noAnswer + s.timeouts + s.garbage,
              s.noAnswer, s.timeouts, s.garbage, s.configLost, s.badPct};
    s.levelHold = 0;
  }
  sampleHz = rate;
}

void requestScan() {
  Guard g;
  scan = true;
}

int history(Hit out[kHistory]) {
  Guard g;
  memcpy(out, hist, sizeof(Hit) * histCount);
  return histCount;
}

bool takeNew(Hit& out) {
  Guard g;
  if (!histCount || hist[0].id == lastTaken) return false;
  out = hist[0];
  lastTaken = out.id;
  return true;
}

Settings settings() {
  Guard g;
  return cfg;
}

void setSensitivity(float k) {
  Guard g;
  cfg.sensitivity = constrain(k, 3.0f, 20.0f);
  cfgDirty = true;
}

void setMinG(float v) {
  Guard g;
  cfg.minG = constrain(v, 0.02f, 2.0f);
  cfgDirty = true;
}

void setSwap(bool swap) {
  Guard g;
  if (cfg.swap == swap) return;
  cfg.swap = swap;
  calCount = 0;  // eski parmak izleri ters sensör sırasıyla alındı
  calDirty = cfgDirty = true;
  restart = true;
}

void mute(uint32_t untilMs) { muteUntil = untilMs; }
bool muted() { return isMuted(); }

void setTarget(int t) {
  Guard g;
  targetIdx = t >= 0 && t < kTargets ? t : -1;
}

int target() {
  Guard g;
  return targetIdx;
}

void targetCounts(uint8_t out[kTargets]) {
  Guard g;
  memset(out, 0, kTargets);
  for (int n = 0; n < calCount; n++)
    if (out[cal[n].target] < 255) out[cal[n].target]++;
}

void clearTarget(int t) {
  Guard g;
  int keep = 0;
  for (int n = 0; n < calCount; n++)
    if (t >= 0 && cal[n].target != t) cal[keep++] = cal[n];
  calCount = keep;
  calDirty = true;
}

}  // namespace hits
