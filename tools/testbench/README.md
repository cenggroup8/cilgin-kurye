# Test bench

One page and one runner for the 4 December demo. Every module runs **alone**, with fake
input, and shows its output as graphs and pass/fail checks. The same scenarios also run
without the page, from the terminal.

Owners: Umutcan (core, M2, M6-1), Berk (M1, M4, M5, city map view),
Muhib (M3, M6-2, M6-3, LED board view).

## Rules

1. **A module runs without the other modules.** An adapter may use only:
   its own module folder, `contracts/`, `tools/testbench/fakes/` and `tools/testbench/src/`.
   A fake may use only `contracts/`, `src/` and other fakes.
   `npm run check-imports` (also part of `npm test`) fails if an import breaks this.
2. **The bench does not change module code.** It only calls the code (import or run a
   command). If a module needs a small hook (for example one more output line in its demo),
   that is a normal pull request to that module, reviewed by its owner.
3. The bench has its own `package.json`. Module `package.json` files, tests and CI do not change.
4. The bench does not replace the module tests. `npm test` / `make test` stay the source of truth.
5. A module without an adapter (or not ready) is shown grey with the reason. The page still works.

## Run

Node.js 20 or newer. Once: `npm ci` here and in every module folder an adapter uses
(for M2: `cd ../../M2-network && npm ci`). The M6 parts `sensor` and `leds` also need a C++
compiler (`g++`, `c++` or `clang++`; no make). On Windows: `winget install BrechtSanders.WinLibs.POSIX.UCRT`,
then open a new terminal.

```
cd tools/testbench && npm ci
npm run bench -- list               # modules, scenarios, what is not ready
npm run bench -- m2                 # every timed scenario of M2
npm run bench -- m2 loss30          # one scenario (name or a part of it)
npm run bench -- all                # every timed scenario of every ready module
npm run bench:replay -- runs/<file>.ndjson
npm run bench:ui                    # page on http://localhost:5173
npm test                            # tests of the bench itself + check-imports
```

Exit code 0 only when every scenario passed. Options: `--seconds N`, `--no-save`, `--verbose`.

On the page: choose a scenario on the left. Its card shows what the module takes and gives,
the fake data, the expected result and **where the data comes from** (below); **Başlat**
runs it. A link can open one (`#show=m2/3-loss30`), start one (`#run=m2/3-loss30`) or play a
saved run (`#replay=<file>.ndjson&speed=2`).

A scenario **passes** when it sent at least one check, every check is ok (the last one with
each name counts), and every name in `expect` came.

## Output

The adapter sends one record for each thing that happens. There are three kinds (and log):

| Kind | Fields | Shown as |
| --- | --- | --- |
| `metric` | `t`, `mod`, `name`, `value`, optional `unit` | line graph: one graph per unit, one line per name |
| `event` | `t`, `mod`, `name`, optional `data` | dot on the event time line, one row per name |
| `check` | `mod`, `name`, `ok`, optional `detail` | ✔ / ✘ row in the check list |
| `log` | `mod`, `text` | the log box |

`t` is in seconds from the start of the scenario, `mod` is the module (`M2`).
The runner adds both when the adapter leaves them out.
An event whose name starts with `view.` is data for a module view only (for example the LED
colours of `view.leds` for the board view): it is saved and replayed, but not drawn on the event
time line and not printed by the CLI.
A metric whose name starts with `set_` is a value that was set (for example `set_delay_ms`
next to the measured `delay_ms`); it is drawn as a grey step line in the same graph.

Examples:

```
{"kind":"metric","name":"delay_ms","value":76.7,"unit":"ms"}
{"kind":"event","name":"hit","data":{"zone":4}}
{"kind":"check","name":"vibrate arrives once","ok":true,"detail":"2 sent, 2 arrived"}
```

**Program output (C++, existing demo scripts).** A program does not need JSON. The runner
reads its standard output line by line:

```
@metric delay_ms 2.1 ms
@event hit zone=4 strength=6
@check "no false event on a quiet table" ok
@check "zone right or next to it" fail 352/360
```

A JSON line works too. A line that starts with `✓` / `✔` (passed) or `✗` / `✘` (failed) is a
check as well (`✓ name: detail`), so existing demos that print their checks need no change.
Every other line goes to the log box.

Every run is saved as `runs/<module>-<scenario>-<time>.ndjson`: one record per line, a
`run` line first and a `result` line last. A saved run can be played again on the page
(our backup on demo day). `runs/` is not committed, except demo runs added with `git add -f`.

## Scenario

One YAML file per scenario in `scenarios/<module>/`, for example `scenarios/m2/3-loss30.yaml`:

```yaml
module: M2
title: "30 % loss on both directions"
seconds: 12               # leave out (or null) for a live scenario: runs until Stop
params:                   # start values; the adapter knows what they mean
  loss_pct: 30
  expect_loss_pct: [18, 42]
inputs:                   # controls on the page
  - { name: loss_pct, type: slider, label: "Loss (%)", min: 0, max: 50, step: 10 }
  - { name: vibrate, type: button, label: "Vibrate all motors" }
  - { name: hit, type: button, label: "Hand hit, zone", options: [0, 1, 2, 3, 4, 5, 6, 7, 8] }
  - { name: phase, type: select, options: [lobby, playing], start: lobby }
  - { param: board.max_ma }          # range, start and label from the M1-5 parameter list
script:                   # timed inputs, the same as pressing on the page
  - { at: 2, input: vibrate }
  - { at: 3, input: hit, value: 0 }
expect: ["vibrate arrives once", "state loss 18–42 %"]
views: [board]            # module views (below), optional
```

A file name starting with a number keeps the order on the page (`1-clean`, `2-delay80`).

**Inputs a person may change before Başlat** (the teacher makes a value bigger or smaller):

```yaml
params: { loss_pct: 30, check_loss: true }
edit:
  - { name: loss_pct, type: slider, label: "Kayıp (%)", min: 0, max: 50, step: 5 }
  - { name: state_hz, type: select, label: "Durum / s", options: [10, 20, 30] }
  - { param: board.max_ma }          # bounds from the M1-5 list
```

The card shows these as a form. Only these params can change, only inside their bounds
(the server refuses other values). The scenario file stays as it is; the new values are used
for that run only and saved with it (`changes`), and "Veriler nereden geliyor?" lists them.
Checks must follow the value that was set (for example "state loss near the set loss"), not a
fixed range. Terminal: `npm run bench -- m2 loss30 --set loss_pct=45`.

A command scenario can map a param to an environment variable **that the demo already reads**
(`env: { STEP_SECONDS: step_seconds }`), so it can be changed without touching the demo.
Other command demos keep their inputs in their own files: the bench does not change module code.

**An existing demo or test, without an adapter.** A scenario with `run:` only runs a command
until it ends (5 minutes at most). Its `✓ / ✗` lines are the checks, and its exit code is the
check "program ends without error":

```yaml
module: M1
title: "Maç ve lobi (M1-2)"
run: { cwd: M1-game-server, cmd: "npm run demo:match" }
install: [M1-game-server]        # npm ci there before the first run
needs: [M1-game-server/test/scenarios/match-demo.ts]   # not there: shown as waiting for `pr`
pr: "#59"
tool: make                       # optional: a program that must be on the computer
files: [M1-game-server/src/match/match.ts]
fake: "Script M2 ve M3'ün yerine geçiyor …"     # what the module gets instead of the others
result: "Aşamalar sırayla: lobi → geri sayım → oyun → bitiş …"   # what a person must see
```

The `demo-*.yaml` files came from the module demo page of #108 (Muhib).

**What the module takes and gives:** `scenarios/<module>/module.yaml` (`name`, `team`, `doc`,
`summary`, `inputs` and `outputs` as in the v2.1 tables). The page shows it on top of the card.

## Where the data comes from

The teacher must be able to see that the input is not made up. Every scenario lists its files:

```yaml
sources:
  - { file: M2-network/src/board/boardLink.ts, role: code, note: "test edilen kod" }
  - { file: M2-network/test/fakes/boardEmu.ts, role: fake, note: "sahte tahta" }
  - { file: contracts/board_protocol.md, role: contract }
```

Roles: `code` (the tested code), `fake` (fake input), `contract`, `data`, `test`. The files of
`files:`, the scenario file and the adapter are added by themselves. For each file the page
shows the last commit that changed it, a sha256 of its content and a GitHub link to exactly
this version (or a warning when it has changes that are not committed). The same list, with
the commit of the repository, is saved at the top of every run in `runs/`, so a replay shows
which code and which input made it. `npm test` checks that every listed file exists.

## Adapter

`adapters/<module>/index.ts` (module = `m1` … `m6`) exports `create()` and, if needed, `ready()`:

```ts
import type { Adapter, AdapterModule } from "../../src/adapter.js";

export function create(): Adapter {
  return {
    start(scenario, ctx) { /* start the module with fakes; ctx.emit({ kind: "metric", ... }) */ },
    input(name, value)   { /* a control on the page or a script step */ },
    async stop()         { /* stop everything, emit the last checks; must end within 2 s */ },
  };
}
export function ready() { return null; } // or the reason why it cannot run (shown grey)
export default { create, ready } satisfies AdapterModule;
```

`ctx` has `emit(record)`, `now()` (seconds since the start) and `done()` (the adapter has
finished before the time is over). The module code is imported with a relative path, for
example `../../../../M2-network/src/board/boardLink.js`. Use free ports (port 0), so two
adapters can run at the same time. Full examples: `adapters/m2/index.ts` (imports TypeScript),
`adapters/m6/link.ts` (builds and runs a C++ program, reads its lines, uses a shared fake).

A module with several parts (M6: link, sensor, LEDs) has one adapter that chooses the part
with `params.part` of the scenario (`adapters/m6/index.ts`); each part is its own file.

**M6 `sensor` (M6-2) and `leds` (M6-3).** `adapters/m6/sensor.cpp` and `leds.cpp` are small
programs of the bench that are built with the real firmware files (`src/quake`, `src/led`) and,
for the sensor, the simulated board of the M6-2 tests (`firmware/test/sim_board.h`). `cpp.ts`
builds them with one compiler call into `adapters/m6/build/` (again only when a file changed),
gives the page controls to them as lines on the standard input, and writes `quit` at Stop, so the
program sends its last checks itself. The firmware is not changed.

**M3 (M3-4 NPC traffic).** `adapters/m3/index.ts` imports the traffic code of M3-4 and the fake
6 × 6 city of M3 (`test/fakes/fakeRoadGraph.ts`) and gives what M1 would give every tick. The
traffic runs faster than real time (`time_scale`). A script value `"$name"` is the param `name`
of the run, so a timed step follows a value changed on the page. Until #65 is on main the M3
scenarios show "#65 ile gelecek".

For a program (C++ test, `make demo`, a demo script) use the ready command adapter:

```ts
import { commandAdapter } from "../../src/adapter.js";
export const create = () => commandAdapter({
  cmd: "make", args: ["demo"], cwd: join(REPO_DIR, "M6-led-board/firmware/test/link"),
  inputLine: (name, value) => `${name} ${value}`,   // optional: page control → a line on stdin
});
```

It gives the scenario params to the program as `BENCH_<NAME>` environment variables
(and `BENCH_SECONDS`), reads its output as above, adds the check "program ends without error",
and stops the program (with everything it started) when the time is over.

## Views

Every run has the standard views: check list, line graphs, event time line, log.
A module can add its own view: `web/views/<name>.js`, named in `views:` of a scenario.

```js
export default function view(el, { head }) {   // el: an empty card on the page
  return {
    rec(r) { /* every record of the run */ },
    end(result) { /* the run is over (optional) */ },
  };
}
```

Colours: use the CSS variables of `web/style.css` (`--s1` … `--s8` for series in this order,
`--ink`, `--ink-2`, `--grid`, `--surface`); they also work in dark mode.

| View | Owner | Used by | State |
| --- | --- | --- | --- |
| city map (2D, `contracts/city_plan.json`) | Berk | M1, M3, M5 | planned |
| `board`: LED board, 788 LEDs at their places from the LED map, in the sent colours (`view.led_map`, `view.leds`) | Muhib | M6-3 | done |
| `zones`: zone heat map (3 × 3 hits, right / next zone / wrong) | Muhib | M6-2 | done |

The sensor signal of M6-2 is a standard line graph (`shake_g` with `threshold_g` and the set room
noise).

## Folders

```
tools/testbench/
  src/                 runner, output reader, CLI, page server, import check   (Umutcan)
  web/                 page and standard views; web/views/ module views         (Umutcan, views: owners)
  fakes/               shared fake server, board, phone                         (everyone)
  adapters/m1..m6/     one folder per module                                    (owners above)
  scenarios/m1..m6/
  runs/                saved runs
  test/                tests of the bench
```

## Not in this version

- No changes to module code, tests or contracts.
- No real board and no real phones; the bench uses only fakes.
- The bench is not a part of the game. It is for tests and the demo.
- The page server listens on this computer only (127.0.0.1).
