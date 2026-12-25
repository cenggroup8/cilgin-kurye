# M2 Network and Synchronization

M2 connects the phones, the admin page and the LED board to the game server. It does not make game decisions. It takes messages from outside, checks them and gives them to M1. After each tick it takes the state from M1 and sends it to everybody. M2 also makes sure that nothing from outside can change the game state directly. For the admin, it measures the network and it can make the network worse on purpose for tests.

| Runs on | Technology | Requirements |
|---|---|---|
| Main computer, in the same server program as M1 | TypeScript on Node.js, WebSocket for phones and admin, TCP and UDP for the LED board, MessagePack binary messages, QR code for joining | R1 R9 R10 R11 |

## Inputs and outputs

| **Direction** | **Data** | **From / to** | **Content** |
|---|---|---|---|
| In | Phone messages | M4, WebSocket | Hello with player key, name and game code, join with team, controls, “Find me”, ping replies |
| In | Admin messages | M5, WebSocket | Commands, parameter changes, requests for parameters and the game log |
| In | Board messages | M6, TCP and UDP | Earthquake events and status on TCP. Sensor samples and delay replies on UDP |
| In | State and metrics | M1 | Frozen game state and board state every tick, metrics twice per second |
| Out | To M1 | M1 | Checked controls, joins, “Find me”, admin commands, board events, lost and returning players, network metrics |
| Out | To phones | M4, WebSocket | Game state 30 times per second, join replies, ping, frame rate limit |
| Out | To admin | M5, WebSocket | State 10 times per second, metrics, replies, board data |
| Out | To board | M6, TCP and UDP | Config and vibrate commands on TCP. Board state and delay probes on UDP |

## Planned layout

```
src/
  http/        M2-1  pages, 3D models, city plan, QR and game code
  session/     M2-1  sessions and access
  codec/       M2-2  message coding and checks
  queue/       M2-2  input queue
  broadcast/   M2-3  state broadcaster
  metrics/     M2-3  ping and measurements
  board/       M2-4  board TCP channel and UDP stream
  netem/       M2-4  network emulator
test/
  fakes/       M2-3  fake M1 and bot phones
```

Each part can be built and tested alone with test data, as the module document describes.

## Run and test

Node.js 20 or newer.

```
npm install
npm test            # all tests
npm run demo        # start the server; join from a phone with the QR code
npm run demo:bots   # bot phones show the M2-1 demo points, then the demo ends
npm run demo:checks # M2-2: bad messages never reach M1 (see below)
```

`npm run demo` prints the game code, the phone address and a QR code. The admin page is at
`http://localhost:8080/admin`. `PORT=9000 npm run demo` uses another port.

Build M4 and M5 with `npm run build` in their module folders to serve the player page at `/`
and the admin panel at `/admin/`. M2 falls back to its demo pages for builds that are missing.

## M2-1: web server, join, sessions

| Part | Files |
|---|---|
| Six digit game code, new code on request | `src/http/gameCode.ts` |
| QR code with the address of the main computer and the game code | `src/http/joinInfo.ts` |
| Pages, 3D models (`/models/`), city plan (`/city_plan.json`), `/qr.svg?code=` (only with the right game code) | `src/http/httpServer.ts` |
| Fallback phone and admin demo pages | `src/http/pages/` |
| Session record, player key, 8 places, one admin | `src/session/registry.ts` |
| WebSocket links: `/ws` for phones, `/ws/admin` for the admin | `src/session/wsServer.ts` |
| Starts everything | `src/server.ts` |

What M2-1 tells M1 (`PlayerEvents` in `src/session/types.ts`): a player joined with a team,
a player's link was lost, a lost player came back. M2-2's input queue will carry these to M1;
until then the tests and the demo use a small recording stand-in for M1.

Messages of M2-1 (now in `contracts/messages.md`):

| Direction | Message |
|---|---|
| Phone → server | `{t:"hello", key, name, code}` — must be the first message |
| Phone → server | `{t:"join", team}` |
| Server → phone | `{t:"welcome", player, returning}` or `{t:"error", reason}` |

Close codes: 4001 another admin logged in, 4002 the same player opened on another page,
4003 the hello was rejected (`bad_code`, `too_many_codes`, `full`, `bad_hello`).
From the phone: 4004 the player pressed "leave", so M1 frees the place in the lobby at once.

Open points for the team:

- `contracts/` is not on `main` since the restart. `/city_plan.json` reads
  `contracts/city_plan.json` and gives 404 until the file is back.
- The document does not say when a lobby place is freed. Here a place without a team is free when
  its link closes. A place with a team stays with its key until M1 frees it (`registry.release`):
  after 30 s away in the lobby (sooner when another phone or a smaller game needs the place), or at a reset. In a game it is always kept.
- Ten wrong game codes from one address: it waits until a minute after the first one, also with
  the right code (`too_many_codes`). Players that already joined are not stopped.
- A key that already joined can come back after the admin makes a new game code.
- The session number that changes on every server start (document 6.5) belongs to the
  board link and is not part of M2-1.

## M2-3: state broadcaster, ping and metrics

| Part | Files |
|---|---|
| State broadcaster: the frozen state of a tick is encoded once and every phone gets the same bytes; a smaller state for the admin 10 times per second; the board state to the board link (M2-4) | `src/broadcast/stateBroadcaster.ts` |
| Ping twice per second; round trip time, jitter (RFC 3550 smoothing), clock offset, frame rate and the last state of each phone | `src/metrics/pingMeter.ts` |
| Admin state: M1's game state in the `AdminState` shape of M5-1 (phase, time left, game code, players, NPC cars, obstacles, delivery targets); an empty lobby state before the first tick | `src/broadcast/adminState.ts` |
| Metrics and board data on to the admin; two minutes of history, the full parameter list and the current state for an admin page that connects again (`snapshot_get`) | `src/broadcast/adminFeed.ts` |
| Everything in the server: `attachBroadcast({ server, toM1, board, gameCode })` | `src/broadcast/broadcastHub.ts` |
| Fake M1: a moving test state 30 times per second in the shape of M1-1 (#78), metrics twice per second, writes down every input | `test/fakes/fakeM1.ts` |
| Bot phones (up to 8): join, send controls 10 times per second and "Find me", answer pings (late on purpose if asked), send broken messages on purpose (`sendBroken`), count the states | `test/fakes/botPhone.ts` |

How M1 uses it: `hub.publish({ tick, game, board })` after every tick, `hub.metrics(samples)`
twice per second, and `toM1(measures)` gives M1 the network measurements twice per second.
Messages after the hello first go to `hub.onMessage()`; it returns `false` for messages
that belong to other parts.

```
npm test                                            # all tests
LONG_RUN_MS=600000 npx vitest run test/m2-3-bots.test.ts   # 8 bot phones for 10 minutes
npm run demo:broadcast                              # fake M1 + 8 bots for 10 s, with a report
DEMO_SECONDS=600 PING_DELAY_MS=80 npm run demo:broadcast    # long run, bots answer pings 80 ms late
```

The demo prints its INPUT (fake M1, 8 bots, the added delay, an admin page) and its OUTPUT:
states each phone got, the measured ping next to the added delay, the messages that reached
the fake M1 and the states and metrics the admin page got.

Measured on a laptop, fake M1 at 30 ticks per second with 8 bots: every phone got every
state (300/300 in 10 s), the state of the fake M1 is about 2.8 kB, encoding it takes about
0.1 ms, and all phones together get about 650 KiB/s. With bots that answer 80 ms late, the
measured ping is 82–83 ms.

Messages of M2-3 (now in `contracts/messages.md`):

| Direction | Message |
|---|---|
| Server → phone | `{t:"state", seq, s}` — `seq` is the tick, `s` the frozen game state |
| Server → phone | `{t:"ping", id, st}` — `st` server time in ms |
| Phone → server | `{t:"pong", id, ct, fps, last}` — phone time, frame rate, last state `seq` |
| Server → phone | `{t:"net", fps_limit}` — frame rate limit of this phone (0–120, 0 = none), from `net.<p>.fps_limit`; sent when it changes and when the phone joins or comes back. M1-1 connects it with `sinks: { M4: (name, value) => hub.netParam(name, value) }` |
| Server → admin | `{t:"state", state}`, `{t:"metrics", samples}`, `{t:"board", board}`, `{t:"params", list}`, `{t:"param", name, value}`, `{t:"event", entry}` |
| Admin → server | `{t:"snapshot_get"}`, answered with `{t:"snapshot", state, params, metrics, board, events, marks}`. `marks` are the commands M1-5 accepted in the last two minutes (`{time, name}`, #101); M1-1 reports each one with `hub.commandAccepted(name, args)` when its `reply` is `ok` |

The admin shapes are the ones the admin page of M5-1 (#73) reads.

## M2-2: codec and checker, input queue

The messages of the phone and the admin are in [`contracts/messages.md`](../contracts/messages.md)
(separate pull request, plan #21 rule 2). The draft tables of M2-1 and M2-3 above follow it.

| Part | Files |
|---|---|
| Message tables: every type of the phone and the admin link, its fields and ranges, and which messages may be lost | `src/codec/schema.ts` |
| MessagePack coding and decoding; JSON text as a readable form for development (`M2_READABLE=1`) | `src/codec/codec.ts` |
| Limits for each link on the raw bytes, before decoding: largest message, messages and bytes per second | `src/codec/limits.ts` |
| Checker: type and fields, every value in its range, own player only, old or repeated `seq` dropped; a passed message is rebuilt with only the contract fields and gets the `droppable` mark | `src/codec/checker.ts` |
| Input queue: checked inputs wait for the next tick, M1 takes them all with `take()` in the shape of M1-1's `TickInput` (#78); joins, lost and returning players too | `src/queue/inputQueue.ts`, `src/queue/types.ts` |
| The incoming line in the server: limits → codec → checker → queue, M2-3 or a request | `src/codec/inbound.ts` |

How it goes into the server:

```ts
const queue = new InputQueue();
const inbound = createInbound({ queue, send: (id, m) => server.send(id, m), others: (s, m) => hub.onMessage(s, m) });
const server = await startM2Server({ events: queue, onMessage: inbound.onMessage, admit: inbound.admit });
// M1-1: new GameLoop(world, rng, deps, () => queue.take())
// M2-4 (#63): quake: (e) => queue.boardEvent(toBoardEvent(e)) for an earthquake event of the board
```

Two small changes in the M2-1 code: `wsServer.ts` calls `admit` with the size of every message
before decoding, decodes with the M2-2 codec, and checks that the team of a join is 0–3.
`server.ts` passes the two options on. Without them it works as before.

```
npm test                  # all tests
npm run demo:checks       # fake M1, 6 good bots and 2 links that send every kind of bad message
M2_READABLE=1 npm run demo   # the server also takes JSON text, for typing messages by hand
```

`npm run demo:checks` ends with a check list: no bad message reached M1, a flood was cut at the
limit, and every "Find me" of the good bots reached M1.

## Team

Tuğberk Akbulut, Ayşe Poyraz, Hasan Hüseyin Özdemir, Umutcan Ocak

## Documents

- Modules and Requirements v2.1: [PDF](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.pdf) · [Markdown](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.md)
- Plan for the 4 December demo: issue #24
