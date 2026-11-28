// M6-2 for the bench (Muhib): the real hit detector and motor controller of the board
// program (M6-led-board/firmware/src/quake) on the PC, fed by the simulated board of the
// M6-2 tests (firmware/test/sim_board.h: room noise, slow tilting, hand hits, motor shaking).
// No sensor, no motors, no M1: the page (or the scenario script) gives the hits and commands.
//
// Runs in real time at 200 samples per second until "quit" on the standard input.
//
// Params (BENCH_<NAME>):  HIT_G (2.0)     peak shaking of a hand hit, g (2 g = strength 5)
//                         NOISE_G (0.01)  room noise, g;  BUMP_G (0) small bumps of normal play
//                         VIB_DUTY (1.0)  strength asked by "vibrate" (the limit is 0.8)
//                         VIB_MS (1500), SEED (1)
// Lines on the input:     hit <zone 0-8> · vibrate · link_lost · link_up · noise <g> · hit_g <g> · quit
// Output:                 @metric shake_g / threshold_g / set_noise_g (g), motor_duty
//                         @event hit_sent, quake, vibrate_sent, link_lost ...; @check at the end
#include <algorithm>
#include <cmath>
#include <sstream>
#include <vector>

#include "../../../../M6-led-board/firmware/src/quake/hit_detector.h"
#include "../../../../M6-led-board/firmware/src/quake/motor_controller.h"
#include "../../../../M6-led-board/firmware/test/sim_board.h"
#include "bench_out.h"

using namespace quake;

namespace {

constexpr float kHz = 200.0f;

struct FakeMotors : MotorOutput {
  float duty[kMotorCount] = {0, 0, 0, 0};
  void setDuty(int m, float d) override { duty[m] = d; }
  float max() const { return *std::max_element(duty, duty + kMotorCount); }
};

struct Hit {
  double t;
  int zone;
  float peakG;
  float threshold;  // threshold of the detector when the hit came
  int events = 0;
  int foundZone = -1;
  float mag = 0;
};

bool nearZone(int a, int b) { return std::abs(a / 3 - b / 3) <= 1 && std::abs(a % 3 - b % 3) <= 1; }

// Strength for a peak shaking on the default scale (calibration.h): 2 g is 5, each doubling +2.
float expectedMag(float peakG) {
  QuakeCalibration c;
  float m = 5.0f + c.magPerDoubling * std::log2(peakG / c.standardPeakG);
  return std::min(10.0f, std::max(0.0f, m));
}

}  // namespace

int main() {
  float hitG = float(bench::param("BENCH_HIT_G", 2.0));
  float vibDuty = float(bench::param("BENCH_VIB_DUTY", 1.0));
  uint32_t vibMs = uint32_t(bench::param("BENCH_VIB_MS", 1500));
  sim::Board board(uint32_t(bench::param("BENCH_SEED", 1)), kHz);
  board.noiseG = float(bench::param("BENCH_NOISE_G", 0.01));
  board.bumpG = float(bench::param("BENCH_BUMP_G", 0.0));

  DetectorTiming timing;
  HitDetector detector({}, timing);
  FakeMotors out;
  MotorController motors(out);
  bench::Input input;
  bench::Clock clock;

  bench::line("M6-2 hit detector and motors, simulated board at %.0f Hz: hit %.2f g, room noise %.3f g", kHz, hitG, board.noiseG);
  bench::line("the detector learns the room noise for the first %.0f s; hits before that give no event", timing.learnSeconds);

  std::vector<Hit> hits;
  int falseEvents = 0, motorEvents = 0, hitsInMotorWindow = 0, vibrates = 0;
  double motorWindowEnd = -1;  // events until then belong to the motors
  bool linkUp = true;
  float maxDuty = 0, maxStep = 0, lastDuty = 0;
  int linkLostChecks = 0, linkLostOk = 0;
  uint32_t asked = 0;  // ramp of the last command, for the soft start check
  float minThresholdOverNoise = 1e9f;

  uint64_t samples = 0;
  float shakeMax = 0;
  double nextOut = 0.05;
  bool quit = false;
  while (!quit) {
    std::string cmd;
    while (input.next(cmd)) {
      std::istringstream in(cmd);
      std::string w;
      in >> w;
      double t = clock.now();
      if (w == "quit") quit = true;
      else if (w == "hit") {
        int zone = 4;
        in >> zone;
        zone = std::min(8, std::max(0, zone));
        float u = (zone % 3 + sim::uniformIn(board.rng(), 0.25f, 0.75f)) / 3.0f;
        float v = (zone / 3 + sim::uniformIn(board.rng(), 0.25f, 0.75f)) / 3.0f;
        board.hit({u, v, hitG});
        hits.push_back({t, zone, hitG, detector.threshold()});
        bench::line("@event hit_sent zone=%d u=%.2f v=%.2f peak_g=%.2f", zone, u, v, hitG);
      } else if (w == "vibrate") {
        VibrateCommand c;
        c.mask = 15;
        c.duty = vibDuty;
        c.ms = vibMs;
        c.rampMs = 200;
        asked = std::max(c.rampMs, motors.limits().minRampMs);
        // The motors run on the time of the samples (the loop below), not on the wall clock.
        if (motors.start(c, uint32_t(samples * 1000 / uint64_t(kHz)))) {
          vibrates++;
          bench::line("@event vibrate_sent mask=15 duty=%.2f ms=%u", vibDuty, vibMs);
        }
      } else if (w == "link_lost" || w == "link_up") {
        linkUp = w == "link_up";
        bench::line("@event %s", w.c_str());
      } else if (w == "noise") {
        in >> board.noiseG;
      } else if (w == "hit_g") {
        in >> hitG;
      }
    }
    if (quit) break;

    // Samples up to now, 200 per second.
    double now = clock.now();
    while (samples < uint64_t(now * kHz)) {
      samples++;
      double t = samples / double(kHz);
      bool wasRunning = motors.running();
      motors.update(uint32_t(t * 1000), linkUp);
      if (!linkUp && wasRunning) {
        linkLostChecks++;
        if (out.max() == 0 && !motors.running()) linkLostOk++;
      }
      detector.setMotorsRunning(motors.running());
      board.motors(out.max() > 0, 1.5f * out.max());
      if (motors.running()) motorWindowEnd = t + timing.motorSettleMs / 1000.0 + 0.2;
      float d = out.max();
      maxDuty = std::max(maxDuty, d);
      if (d > lastDuty) maxStep = std::max(maxStep, d - lastDuty);
      lastDuty = d;

      QuakeEvent e;
      if (detector.addSample(board.next(), e)) {
        bench::line("@event quake id=%u src=%s zone=%d mag=%.2f conf=%.2f u=%.2f v=%.2f", e.id, sourceName(e.src), e.zone, e.mag, e.conf, e.u, e.v);
        if (e.src == Source::Motor) motorEvents++;
        else if (t <= motorWindowEnd) hitsInMotorWindow++;
        // A hand hit event belongs to the last hit of the last second.
        Hit* h = nullptr;
        for (auto& x : hits)
          if (t - x.t < 1.0 && t >= x.t) h = &x;
        if (e.src == Source::Hit) {
          if (h) {
            if (h->events++ == 0) h->foundZone = e.zone, h->mag = e.mag;
          } else falseEvents++;
        }
      }
      shakeMax = std::max(shakeMax, detector.lastShake());
      if (t > timing.learnSeconds && !motors.running())
        minThresholdOverNoise = std::min(minThresholdOverNoise, detector.threshold() / std::max(1e-6f, board.noiseG));
    }
    if (now >= nextOut) {
      nextOut += 0.05;
      bench::metric("shake_g", shakeMax, "g");
      bench::metric("threshold_g", detector.threshold(), "g");
      bench::metric("set_noise_g", board.noiseG, "g");
      bench::metric("motor_duty", out.max(), "duty");
      bench::metric("set_motor_limit", motors.limits().maxDuty, "duty");
      shakeMax = 0;
    }
    clock.until(now + 0.005);
  }

  // ---- the last checks ----
  int judged = 0, found = 0, extra = 0, nearOk = 0, exact = 0, weak = 0, weakFound = 0;
  float magErr = 0;
  for (const Hit& h : hits) {
    if (h.t < timing.learnSeconds) continue;
    if (h.peakG >= 2 * h.threshold) {
      judged++;
      if (h.events > 0) found++;
      extra += std::max(0, h.events - 1);
      if (h.events > 0) {
        if (nearZone(h.foundZone, h.zone)) nearOk++;
        if (h.foundZone == h.zone) exact++;
        magErr = std::max(magErr, std::fabs(h.mag - expectedMag(h.peakG)));
      }
    } else if (h.peakG <= 0.5f * h.threshold) {
      weak++;
      if (h.events > 0) weakFound++;
    }
  }
  bench::check("no false event on a quiet table", falseEvents == 0, bench::fmt("%d events without a hit", falseEvents));
  if (judged) {
    bench::check("every hit gives one event", found == judged && extra == 0, bench::fmt("%d hits above the threshold, %d found, %d extra", judged, found, extra));
    if (found) {
      bench::check("zone right or next to it", nearOk == found, bench::fmt("%d of %d right or next to it, %d exactly right", nearOk, found, exact));
      bench::check("strength follows the hit", magErr <= 0.8f, bench::fmt("hit %.2f g: strength %.1f expected, largest difference %.2f", hitG, expectedMag(hitG), magErr));
    }
  }
  if (weak) bench::check("a hit far below the threshold gives no event", weakFound == 0, bench::fmt("%d weak hits, %d events", weak, weakFound));
  if (samples > timing.learnSeconds * kHz) {
    bench::check("threshold stays above the room noise", minThresholdOverNoise >= 3.0f,
                 bench::fmt("threshold %.3f g, room noise %.3f g (at least 3 times)", detector.threshold(), board.noiseG));
  }
  if (vibrates) {
    bench::check("motor shaking is one motor event, no hit", motorEvents == vibrates && hitsInMotorWindow == 0,
                 bench::fmt("%d vibrate, %d motor events, %d hit events while the motors ran", vibrates, motorEvents, hitsInMotorWindow));
    float limit = motors.limits().maxDuty;
    bench::check("motor power stays under the limit", maxDuty <= limit + 1e-4f, bench::fmt("asked %.2f, highest %.2f, limit %.2f", vibDuty, maxDuty, limit));
    float step = limit * (1000.0f / kHz) / float(asked);  // the most power can grow in one sample
    bench::check("soft start: motor power never jumps", maxStep <= step * 1.5f + 0.005f, bench::fmt("largest step %.3f in 5 ms (ramp %u ms)", maxStep, asked));
  }
  if (linkLostChecks) bench::check("motors stop at once when the link is lost", linkLostOk == linkLostChecks, bench::fmt("%d of %d", linkLostOk, linkLostChecks));
  bench::line("%llu samples, %zu hits, %d motor events", (unsigned long long)samples, hits.size(), motorEvents);
  return 0;
}
