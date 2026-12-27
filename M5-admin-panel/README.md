# M5 Admin Panel and Monitoring

M5 is the admin screen. On one page the admin starts and controls the game, changes all parameters during play, puts obstacles on a live map, starts earthquakes and watches the results as live graphs. Each change can be seen in three places: in the 3D city on the phones, on the LED board, and in the graphs on this page.

| Runs on | Technology | Requirements |
|---|---|---|
| Browser on the main computer, or a laptop on the game Wi-Fi. The page comes from M2 | TypeScript web page, a light chart library for the live graphs, a 2D drawing of the city for the live map, MessagePack messages over one WebSocket | R6 R7 R9 R10 R11 |

## Inputs and outputs

| **Direction** | **Data** | **From / to** | **Content** |
|---|---|---|---|
| In | Game state | M1, through M2 | 10 times per second, for the live map |
| In | Metrics | M1, through M2 | Twice per second: scores, delivery times and distances, speeds, falls, traffic, ping, jitter, loss, frame rate, board delay. After a reconnect also the recent history |
| In | Parameters, replies | M1, through M2 | Every parameter with its value and limits, ok or error for each command |
| In | Board data | M6, through M2 | Sensor data, board status, earthquake events |
| Out | Commands | M2, then M1 | Parameter changes, start, pause, resume, end, reset, obstacles, earthquake, new game code |
| Out | Files | Admin | Graph data as CSV, game log |

## Planned layout

```
src/
  comm/      M5-1  communication manager
  topbar/    M5-1  top bar, earthquake panel, event log
  params/    M5-2  parameter manager
  map/       M5-3  map manager
  graphs/    M5-4  graph engine
test/
  fake-server/ M5-2  fake server and recorded game
```

Each part can be built and tested with test data, as the module document describes.

## Team

Batuhan Yanar, Ayşe Poyraz, Berk Andaçgil, Hasan Hüseyin Özdemir

## Documents

- Modules and Requirements v2.1: [PDF](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.pdf) · [Markdown](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.md)
- Plan for the 4 December demo: issue #27

## M5-1 demo

With Node 24 or later, run `npm ci` and `npm run demo` here. Open
`http://localhost:5175`, start the match and try pausing or starting an earthquake.
The end button asks for confirmation before sending the command.
After the match ends, use **Lobiye dön** to prepare the next match, then **Başlat**.
To simulate a drop, run `curl -X POST http://localhost:5175/demo/disconnect`.
The page reconnects and reloads the demo's parameters, map state and metrics.
Opening another tab replaces the first admin session.

`AdminConnection` connects to `/ws/admin`. Its `subscribe()` method delivers
snapshots and updates to the parameter, map and graph packages. Use `command()`
for a request and its reply. The connection emits one change mark for each
successful reply. The snapshot also contains recent server-side marks.
See [`contracts/messages.md`](../contracts/messages.md) for the MessagePack
messages. The demo under `test/comm` is a fixture for this package. The shared
playback server belongs to M5-2 (#49).

Run `npm test`, `npm run typecheck` and `npm run build` to verify the package.
The build writes the admin page to `dist/`.

## M5-2: parameter manager and fake server

| Part | Files |
|---|---|
| Form layout and checks: groups in page order, one table per group for names like `obstacles.<type>.<field>`, a network table with one row per player and one for the board | `src/params/paramModel.ts` |
| Forms on the page: a wrong value is shown and not sent, the server's error is shown and the old value stays, a value changed elsewhere updates the form; every box has a slider on its left that follows it and fills it; the slider sends when it is let go, a typed value waits for the tick (or Enter); a changed parameter shows its value over time in a small window under the pointer | `src/params/paramManager.ts`, `src/params/paramHistory.ts`, `src/params/params.css` |
| Fake server: plays a recorded game with metrics, the package queues, the parameter list and board data; answers every command like M1-5 (#61); can drop the connection | `test/fake-server/fakeServer.ts` |
| Recorded game (one seed, always the same game) | `test/fake-server/recording.ts` |

The forms use the parameter list received from the server. The M5 demo server
uses the fixed example names, defaults and limits in `test/fake-server/demoParams.ts`.

One command for every M5 package:

```
npm ci
npm run fake-server              # http://localhost:5175, the game is already running
npm run fake-server -- --lobby   # start in the lobby instead
curl -X POST http://localhost:5175/fake/disconnect   # drop the admin link
curl -X POST "http://localhost:5175/fake/board?on=0" # board link lost (on=1: back)
npm run demo:params              # M5-2 in the terminal: each input and its output
```

`npm run fake-server` serves **Demo Senaryosu** at `http://localhost:5175/demo`.
Each comparison runs against fresh fake-server state. **Tanıtım** shows M5’s
inputs and outputs. **Yönetim paneli** opens the full admin page with its controls,
live map, logs and graphs.

`npm run demo:params` runs the parameter manager against the fake server step by step: a wrong
value in the form is not sent, a good value comes back to every admin page, the server refuses
a value out of range or an unknown name, a broken message gets an error, the new value is in
the snapshot after a reconnect, and `param_reset` brings the start values back.

Couriers ride in the lane next to the centre line, cars in the outer lane. A `heavy_traffic`
obstacle slows the riders on its road and direction (`obstacles.heavy_traffic.effect`), and
`obstacle_ahead` puts the obstacle 30 m in front of the chosen courier.

The switch **Oyuncunun önüne** on the map sends the obstacles to one player: choose the player in the
list, then every press on an obstacle button puts it in front of that player at once, without a click
on the map. Only that player has a ring on the map. Drop-down lists are `src/ui/dropdown.ts`, not the native `<select>`.

In a test, `attachFakeServer(server, { autoplay: false })` gives the same server with no
timers; `step(ms)` moves the game forward. The fake server sends the state 10 times and the
metrics twice per second, keeps two minutes of metric history for the snapshot after a
reconnect, and a delay or loss set in the network table shows up in the measured ping and loss.
The pages show the mean ping of the last 5 seconds, because single pings over Wi-Fi jump between 10
and 150 ms; the graphs show every ping.

It answers the admin messages of `contracts/messages.md` (#90): `snapshot_get` with one
`snapshot` (parameters, state, metric history, board data, log and change marks), `params_get` with `params`,
`log_get {since?}` with `log`, and every `cmd` with one `reply`. A message it cannot use gets
`error` with `bad_message`, `unknown_type` or `bad_field`, and the fake server keeps running.

The metric names (`score.<team>`, `traffic.*`, `speed.mean_mps`, `falls.total`,
`net.<p>.ping_ms|jitter_ms|loss_pct|fps`, `board.delay_ms`, `board.loss_pct`,
`board.accel_g`, `quake.mag`, `delivery.time_s`, `delivery.distance_m`) are provisional
until M1, M2 and M3 publish their metric lists with #35.

## Look of the page

The panel has the look of the game on the phones (`hud.css` and `end.css` in M4): flat colours, ink
lines, leaning plates and the font Rowdies, which the build takes from `M4-player-client/assets/fonts`
and puts into `main.css`. The colours are the variables at the top of `src/admin.css`.

At the end of a game a plate in the colour of the winner (cream at a draw) drops in from the top on every page
(`src/ui/gameOver.ts`). It lies over the page and stays until it is closed or the next game is set up.

## M5-3: live map

Open **Canlı harita** to try the obstacle brushes, eraser, road closure and
player tools. The dashboard and the map page share the same live canvas.

- The roads are drawn twice as wide as they are and the blocks smaller, so a lane is easy to hit.
  They have the paint of a highway: edge lines, a double yellow line, dashes between the lanes, stop lines and arrows.
  Only the drawing changes (`src/map/projection.ts`); the commands keep the metres of the game.
- With an obstacle or the road closure in hand a lens opens on the road under the mouse and marks the lane. With no
  tool nothing on the roads reacts to the mouse; with the eraser the obstacle under it gets a gold edge. Hold and drag to set the
  length of an obstacle (up to 90 m): the lens stays on the lane where the press began. Esc cancels.
- A double click puts the obstacle on the whole road; held and dragged, on a stretch of all lanes. A single
  click waits 0.3 s for the second one.
- Team mates have the light and the dark colour of their team, and a package has the tint of its player.
  A name shows only under the mouse.
- A click outside the map, or Esc, puts the tool away.
- With an obstacle in hand a junction is one place: the lens tints the whole square, and one click fills it.
- The eraser takes the sign under the mouse, or a long obstacle anywhere on its stretch.

## M5-4: graph engine

| Part | Files |
|---|---|
| Data of the graphs: every metric and board sample as a time series (15 minutes kept), change marks at server time, earthquake marks with strength, zone and source; history after a reconnect is merged, never twice | `src/graphs/model.ts` |
| Which metric goes in which graph (one table; a metric no graph knows gets a graph of its own) and the data of one graph for a time window | `src/graphs/charts.ts` |
| CSV file from the same data the graphs draw: one row per value, change and earthquake | `src/graphs/csv.ts` |
| Drawing with uPlot: live graphs with one main line and its newest value as a big number; **Oyuncular** opens the lines of the players; the tip under the pointer has only the time and the value; a small tick on every graph for each change, the seismic graph with the earthquake flags; 1, 2, 5 minutes or all; game or network graphs; CSV button | `src/graphs/view.ts`, `src/graphs/graphs.css` |

```ts
mountGraphs({ root, seismicRoot, connection });   // connection: AdminConnection of M5-1
```

Graphs: team scores, delivery times and distances, motorcycle speeds, falls, NPC speed and
count, ping (with the board delay), jitter, loss (with the board), frame rate, and the seismic
graph of the board sensor. A change mark comes from M5-1 when a command is accepted; it is made
on the admin's clock and moved to the server's clock, so the line stands where the samples are
even when the admin page runs on another laptop.

```
npm test                 # graphs: test/graphs (model, CSV, and against the fake server)
npm run fake-server      # http://localhost:5175: open Metrikler or Deprem for the graphs
```
