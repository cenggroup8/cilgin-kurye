# Request and commit audit

Audit of 29 November 2026. This repository is public: only GitHub sources are listed here,
nothing from mail or chat.

## Coverage

- GitHub: all refs (312 commits at the start), open PRs and issues, reviews, review threads,
  comments since 28 November 12:00 UTC.
- Commits authored by hashusozdemir: 38 before this audit. No commit by another author names
  them in its message or has them as co-author. Name matches inside diffs are team lists in
  documents.

## Requests to Hasan Hüseyin

| Task | Source | State on 29 November | Next |
|---|---|---|---|
| Enter sends `param_set` twice | Ayşe, review on #83 | Fixed (fb7612c) with a test, pushed, [answered](https://github.com/cenggroup8/cilgin-kurye/pull/83#discussion_r4729159829) | Review of #83 |
| Change the base of #83 to `main` | Ayşe, [#100](https://github.com/cenggroup8/cilgin-kurye/pull/100#issuecomment-7245324429) | Done, `main` merged in (f1936b5), [answered](https://github.com/cenggroup8/cilgin-kurye/pull/100#issuecomment-7247152036) | Agree the order with #117 |
| Check reconnect refill on one panel | Batuhan, [#48](https://github.com/cenggroup8/cilgin-kurye/issues/48#issuecomment-7244957388) | Checked on #117, [answered](https://github.com/cenggroup8/cilgin-kurye/issues/48#issuecomment-7247152414) | None |
| Connect the dialog to `confirmEnd` | Batuhan, [#73](https://github.com/cenggroup8/cilgin-kurye/pull/73#issuecomment-7244208729) | Connected in #86 and #117 | None |
| Look at #116 | Umutcan, [#116](https://github.com/cenggroup8/cilgin-kurye/pull/116#issuecomment-7245069318) | [Test note posted](https://github.com/cenggroup8/cilgin-kurye/pull/116#issuecomment-7247151185), not an approval | Hasan Hüseyin decides on the approval |
| 1 mA over the power limit | Muhib, [#111](https://github.com/cenggroup8/cilgin-kurye/pull/111#issuecomment-7245163947) | Fixed in #119, answered | Review of #119 |
| LED strip driver and main loop wiring | #54, M6 README | Not started | See PROJECT_MEMORY |

Older requests (map width and counts from Muhib, `max_ma` default, change marks of #101, review
points on #84 and #85) are done in merged or pushed commits.

## Commits of this audit

| Commit | Branch | Content | Verified by |
|---|---|---|---|
| a7d7652 | fix/m6-3-power-limit (#119) | M6-3 power limit never exceeded | M6 tests: 3203 + 187 + 110 + 1900 checks |
| fb7612c, f1936b5 | feat/m5-2-param-manager (#83) | Enter sends once; `main` merged in | 20 tests, typecheck, build |
| 8a5654d, 709071b | feat/m5-admin-panel-redesign (#86) | brings both to #86; top bar taken from `main` | 49 tests, typecheck, build |

## Test baseline on `main` (cdfd742)

M1 161 tests, M2 205, M3 40, M4 fake server 3, M5 3, emulators 32, LED map script 2, contracts check.
All passed; builds and type checks passed where a script exists. The ESP32 program was not
compiled (PlatformIO is not installed).
