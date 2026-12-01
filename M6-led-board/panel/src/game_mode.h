// Oyun modu: sunucu olmadan, oyun durumunu panel tuslarina gore kartta uretir ve
// ekibin cizim koduyla (src/team) kareye cevirir.
#pragma once
#include <cstdint>

namespace game {

enum Phase : uint8_t { Lobby = 0, Countdown = 1, Playing = 2, Pause = 3, End = 4, Searching = 5 };
constexpr int kSegments = 60;

void setPhase(Phase p, uint32_t now);
/** Oyunu bitirir; team < 0: en cok teslimat yapan(lar) kazanir. */
void finish(int team, uint32_t now);
void setObstacle(int segment, int type);  // type 0 kaldirir, 1-4 board_protocol.md
void clearObstacles();
const uint8_t* obstacles();
void findMe(uint32_t now);
void knockDown(uint32_t now);
/** Etki alanindaki motorlari dusurur (u, v, radius: tahta birimi). */
void quake(float u, float v, float radius, uint32_t now, uint32_t ms);
void stopQuake();
/** Dusmus motor i (0-7): yeri ve takimi. Dusmemisse false. */
bool fallenRider(int i, uint32_t now, float& u, float& v, int& team);

Phase phase();
int timeLeft();
const int* scores();  // 4 takim

/** rgb: LED sayisi x 3 bayt, harita sirasinda. Gamma uygulanmistir, parlaklik uygulanmamistir. */
void render(uint32_t now, uint8_t* rgb, float brightness, float speed);

}  // namespace game
