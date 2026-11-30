# Project memory

State on 30 November 2026 (`main` = 5facaff, #125 open, grid test in a draft PR). Check GitHub before relying on it.
Module descriptions are in each module's README; this file keeps what they do not.

## Goal and date

4 December 2026: module demo (#21). Each module shows its part with fake inputs.
M5 shows forms, live map and graphs on a fake server; M6 shows demo mode and the board emulator;
M2 shows a fake M1, 8 bot phones and a test board program.

## Owners (draw of 23 November, #21)

| Person | Packages |
|---|---|
| Hasan Hüseyin (hashusozdemir) | M2-3, M5-2, M6-3 (also did the shared admin layout, #86) |
| Umutcan | M1-5, M2-4, M6-1 |
| Batuhan | M3-3, M4-2, M5-1 |
| Ayşe | M2-2, M4-3, M5-4 |
| Berk | M1-1, M4-4, M5-3 |
| Muhib | M3-4, M6-5 |
| Tuğberk | M1-2, M2-1, M6-2 |
| Selim | M1-4, M3-2, M4-1 |
| Abdullatif | M1-3, M3-1, M4-5 |
| Hasan Alperen | M3-5, M6-4 |

## State of Hasan Hüseyin's packages

| Package | State |
|---|---|
| M2-3 state broadcaster, ping, bots (#36) | Done and merged (#84, #103). Umutcan's #116 added the `AdminState` shape. |
| M5-2 parameter manager, fake server (#49) | Merged (#83, through #117). #125 open: demo riders in lanes, traffic slowdown, `obstacle_ahead` on the courier's road. |
| Admin layout | Merged through #117; #86 closed. Batuhan changed the dashboard after that (#121). |
| M6-3 LED map, post processing, output, settings (#54) | Part 1 merged (#85), power limit fix merged (#119). Part 2 (strip driver, main loop) merged (#126), not tried on a board; follow-ups #127 and #128 merged. |

### M6-3 part 2 (#126)

- FastLED 3.10.3 on GPIO16 and GPIO17; settings, console, config and status are in `main.cpp`.
- Builds for the ESP32 (normal and `-DM6_DEMO=1`). PlatformIO: `%USERPROFILE%.platformio-venvScriptspio.exe`.
- Open on the real board: colour order, fps with 788 LEDs and Wi-Fi on, quake detection while the
  LEDs run, flash settings after restart.

## Decisions

- `board.max_ma`: 1000–10000, default 8000 (#88, open). The firmware default is already 8000.
- LED strip: 65 cm board, 12 mm strip, 13 LEDs per road, 788 LEDs, chains of 398 and 390 (#75).
  Older numbers (728, 308 LEDs) are obsolete.
- The admin page is built from `contracts/messages.md`; M5-1 owns `src/comm/` and `src/topbar/`.
- The fake server answers `snapshot_get` with one `snapshot` message, including change marks (#101).
- Admin M5-1 reached `main` through #114 (#73 was merged and then reverted by #113).

## Known problems

- The M5 panel shows no QR code (noted by Umutcan on #124, Batuhan's PR).
- Bots deliver almost nothing when road speeds are passed every tick (noted on #123, M3-5).
- A board at hand is wired as 12 strips of 86 LEDs on separate pins (`tools/led_grid_test`, draft
  PR), not as the two chains of `strip_layout.json`. Agree the final layout with Muhib.
- #50 holds Batuhan's notes for Berk's map (icons, lane width, cursor preview).
- `M5-admin-panel/src/params/paramManager.ts` has no DOM test environment; its test uses a small stub.
- The fake server's heavy traffic factor is a demo value, not M3 physics.

## Next steps

1. Get #125 reviewed (Batuhan).
2. Try the strips on the board (send `loop` during `test white`).
3. Open decisions of #22 that touch M5 and M6 (K7, K10, K11).
