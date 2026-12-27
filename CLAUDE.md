@AGENTS.md

# Çılgın Kurye

CSE 396 project, GTÜ, Group 8 (Board&Byte). Teams deliver packages with motorcycles in a 3D city
on their phones; the real map is an LED board on the table; an admin page runs the game.
Design document: `docs/modules-and-requirements/` (v2.1). Plan and work packages: issues #21–#28.

## Layout and stack

| Folder | Module | Stack |
|---|---|---|
| `M1-game-server/` | game loop, rules, scores | TypeScript, Vitest |
| `M2-network/` | web server, WebSocket, board link, broadcaster | TypeScript, Vitest, MessagePack |
| `M3-physics-traffic/` | physics, NPC traffic, bots | TypeScript, Vitest |
| `M4-player-client/` | phone page | TypeScript |
| `M5-admin-panel/` | admin page, fake server | TypeScript, esbuild, `node --test` |
| `M6-led-board/` | ESP32 program, wiring, prints | C++17, Arduino core, PlatformIO |
| `contracts/` | messages, parameters, city plan shared by all modules | change only by agreed PR |
| `tools/` | commit rules, contract check, emulators, LED map script | Node |

## Test and build

- Node modules: `npm ci`, then `npm test`; `npm run build` (M1, M2, M5), `npm run typecheck` (M3, M5, tools/emulators).
- `tools/contracts`: `npm run check`.
- M6: `make test` in `M6-led-board/firmware/test`, `test/led` and `test/link` (use WSL on Windows).
  After LED map inputs change: `node tools/make_led_map/make-led-map.mjs --check`.

## Rules

- Work on a branch and open a PR; never push to `main`, never force push, never rewrite others' commits.
- Commit subjects start with the package, e.g. `M5-2: ...`. No AI trailers (see AGENTS.md).
- Each package has an owner (#21). Do not change another owner's module without asking them.
- `contracts/` is the interface between modules: code follows it, not the other way round.
- No secrets in the repository (`secrets.h` stays local; see `secrets.example.h`).
- Team messages are short and in Turkish. Code, comments and READMEs are in English.

## More

- `docs/PROJECT_MEMORY.md`: current state, decisions, open work.
- `docs/MAIL_COMMIT_AUDIT.md`: what was asked, by whom, where, and what was done.
