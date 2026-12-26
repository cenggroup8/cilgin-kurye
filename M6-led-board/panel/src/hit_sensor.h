// Tahtaya vurma: iki MPU-6050 (I2C, GPIO21 SDA / GPIO22 SCL, 0x68 ve 0x69).
// Sensörler tahtanın altında, biri sağ üst (kuzeydoğu) köşede, diğeri sol alt (güneybatı)
// köşede. Okuma ayrı bir görevde, saniyede 250 kez yapılır (I2C 100 kHz); LED çizimi onu yavaşlatmaz.
//
// Vuruşun yeri iki yolla bulunur:
//  - Kalibrasyonsuz: iki sensördeki sarsıntı enerjisinin oranı vuruşun köşegen üzerindeki
//    yerini verir (enerji uzaklıkla ~1/d azalır). İki köşedeki sensör köşegenin yanlarını
//    ayıramaz; bu yüzden nokta hep köşegen üstünde çıkar.
//  - Kalibrasyonlu: panelden bir hedef nokta seçilip tahtada o noktaya birkaç kez vurulur.
//    Her vuruşun "parmak izi" (enerji oranı, iki sensörün ilk eğilme yönü, varış farkı)
//    saklanır. Yeni vuruş en yakın parmak izlerinin ağırlıklı ortalamasına konur. Sensörlerin
//    çipte hangi yöne baktığını bilmek gerekmez; kayıtlar flaşta kalır.
#pragma once
#include <Arduino.h>

namespace hits {

constexpr int kSensors = 2;     // 0: sağ üst (kuzeydoğu), 1: sol alt (güneybatı)
constexpr int kTargets = 9;     // kalibrasyon noktaları: 3 x 3, 0 = kuzeybatı
constexpr int kHistory = 8;     // panelde gösterilen son vuruşlar
constexpr float kBoardCm = 65;  // tahtanın kenarı

struct SensorView {
  bool ok;
  uint8_t addr, whoAmI;
  float ax, ay, az;  // g
  float gx, gy, gz;  // derece / sn
  float tempC;
  float level;      // son okumadan beri en büyük sarsıntı (g, yerçekimi çıkarılmış)
  float threshold;  // şu anki vuruş eşiği (g)
  uint32_t errors;  // alttaki üçünün toplamı
  uint32_t noAnswer, timeouts, garbage;  // cevap yok / zaman aşımı / bozuk bayt
  uint32_t configLost;  // çipteki ayar bozuk bulundu, sensör yeniden kuruldu
  float badPct;         // son bir saniyede hatalı okuma yüzdesi
};

struct Hit {
  uint32_t id;       // 0: henüz vuruş yok
  uint32_t ms;       // millis() zamanı
  float strength;    // 0-10
  float u, v;        // tahtada yer: u batı→doğu, v kuzey→güney, 0-1
  int zone;          // 3 x 3 bölge, 0 = kuzeybatı
  bool calibrated;   // yer kalibrasyondan mı geldi
  float confidence;  // 0-1
  float peak[kSensors];     // g
  float energy[kSensors];   // g² toplamı
  float tilt[kSensors][3];  // ilk 24 ms'deki dönme (derece)
  float onsetMs[kSensors];  // pencere başından eşiğin aşıldığı ana kadar (-1: aşmadı)
};

struct Settings {
  float sensitivity;  // eşik = gürültü x bu (3-20)
  float minG;         // eşik bu değerin altına inmez (g)
  bool swap;          // true: 0x69 sağ üstte, 0x68 sol altta
};

void begin();
/** Ana döngüden çağrılır: flaşa kayıt gibi yavaş işler. */
void service();

/** Kablo denemesi: iki sensörü dört hızda okuyup hataları seri porta yazar (birkaç sn sürer). */
void requestScan();

void sensors(SensorView out[kSensors], float& sampleHz);  // seviye tepe değerini sıfırlar
/** Son vuruşlar, en yenisi başta. Dönen sayı kadar doldurur. */
int history(Hit out[kHistory]);
/** Yeni bir vuruş varsa `out`a yazar ve true döner (her vuruş bir kez). */
bool takeNew(Hit& out);

Settings settings();
void setSensitivity(float k);
void setMinG(float g);
void setSwap(bool swap);

/** Kalibrasyon hedefi: -1 kapalı. Hedef açıkken her vuruş o noktaya kaydedilir. */
void setTarget(int target);
int target();
void targetCounts(uint8_t out[kTargets]);
void clearTarget(int target);  // -1: hepsi

/** Bu zamana (millis) kadar vuruş aranmaz, gürültü öğrenilmez; değerler ve grafik sürer.
 *  Motorlar tahtayı titretirken çağrılır: titreşim kendi kendine deprem başlatmasın. */
void mute(uint32_t untilMs);
bool muted();

}  // namespace hits
