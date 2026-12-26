# M4 Player Client and 3D City

M4 is the web page on each player's phone. The player scans a QR code or types the game code, chooses a team, and drives a motorcycle in a low poly 3D city with buttons on the screen. There is no map on the phone. Only a compass arrow shows the direction of the delivery point or of the store. So players must look at the LED board on the table to find their way.

| Runs on | Technology | Requirements |
|---|---|---|
| Player phone, only the web browser, nothing to install. The page comes from M2 | TypeScript web page with Three.js for 3D, low poly models from one Blender file shared with the board buildings, MessagePack messages, local bike physics for prediction | R1 R2 R3 R5 R7 R8 R10 R11 |

## Inputs and outputs

| **Direction** | **Data** | **From / to** | **Content** |
|---|---|---|---|
| In | Page, models, city plan | M2, HTTP | When the page loads: the program, the 3D models and the city plan |
| In | Game state | M2, from M1 | Players, NPC cars, obstacles, scores, compass target, “Find me” waiting time, number of the last control that the server used |
| In | Join reply, ping, net config | M2 | Player, team, colour, server time, frame rate limit |
| In | Touch | Player | Buttons |
| Out | Controls | M2, then M1 | Throttle, brake, steer, a control number |
| Out | Join, “Find me” | M2, then M1 | Player key, name, game code, team, “Find me” request |
| Out | Ping reply | M2 | Phone time, frame rate, last state received |

## Planned layout

```
src/
  net/         M4-3  network client
  screens/     M4-1  screens and HUD
  controls/    M4-2  buttons
  predict/     M4-4  prediction and server reconciliation
  scene/       M4-5  3D city and scene
  physics-model/   bike physics shared by the phone and M4 replay
assets/        M4-5  low poly models and the standalone city plan
test/
  fake-server/ M4-2  fake server and recorded game
```

The player page combines the five packages using one connection. Each package can also be tested with its own fixtures.

The top of the game screen (`src/screens/hud/hud-view.ts`, styles in `hud.css`) uses the font
Rowdies (`assets/fonts`, SIL Open Font License); the build puts it into `main.css`.

The logos of the four teams are in `../assets/branding/teams` (`teams.css`), shared with the admin
panel: a square one, and a wide one that stands in place of the name. The signs of the stores and
the delivery boxes in the 3D city use the square ones from `assets/models/team_logos.png`.

## Run and test

Node.js 22.18 or newer. The build, tests, replay and 3D scene demo run from
the `M4-player-client` folder on its own.

```
npm ci
npm test
npm run typecheck
npm run demo        # five input/output scenarios in the terminal
npm run demo:web    # A/B scenarios and the M4 demo panel on port 7004
npm run dev         # phone page on port 5173; the game server is http://localhost:8080 (M2)
npm run dev -- --replay   # full M4 demo, game code 123456
npm run dev -- --replay --delay-ms 150 --loss 0.05
npm run dev -- --fake   # no game server: a small server that follows the contract (game code 123456)
npm run dev:scene   # standalone 3D driving scene on port 5174
npm run build       # page and assets in dist/, for M2 to serve
```

**Demo Senaryoları** covers the five M4 parts. Each comparison shows editable A/B
inputs, measured outputs and a log for each run. Use `npm run demo` for the terminal
walkthrough or `npm run demo -- prediction` for one scenario. **Demo** opens the QR code
and the desktop game. In this presentation, the client and server share a simple
gas, brake and steering model. The motorcycle can drive through buildings, walls,
cars and obstacles. The standalone `--replay` command runs the full bike physics.
Set `DEMO_PORT` and
`DEMO_GAME_PORT` to run a second copy alongside this one.

`npm run dev` prints the address for a phone on the same Wi-Fi and a QR code of it: scan it with the
phone camera. With `--replay` or `--fake` the QR code also carries the game code (`?code=123456`), so
the join screen fills it in. The Wi-Fi adapter comes first; if the computer has more addresses (WSL,
Hyper-V, VirtualBox, VPN) and the QR code shows the wrong one, choose it: `npm run dev -- --replay
--lan 192.168.1.20`. If the phone cannot open the page, see that both are on the same Wi-Fi (a school
network often keeps devices apart: use a phone hotspot) and that Windows lets Node.js through its
firewall on this network. The page is built again on every load. With `--replay`, choose a team to start a demo match. Use **Çıkış** to leave or **Tekrar oyna** on the
results screen to play again. Ride into your team's shop to pick up a package, then stop in the
yellow delivery ring to score. Open **☰** to keep the obstacles for the whole match or to add
delay and loss to your own connection. The recording also includes an earthquake.
The demo server uses the same movement rules as the phone predictor and has one
player slot. The same browser can reconnect to its ride. After the current
player disconnects, another device can start a fresh match. The demo loads the
copy of the contract city plan in `assets/city_plan.json`.
Tap **Tam ekran** to play without browser bars, including in Chrome on Android.
If fullscreen is unavailable, the button shows instructions for the current browser.
On iPhone, Safari’s Share → Add to Home Screen → Open as Web App opens the game from
the home screen. In Chrome on Android, use the browser’s Install option if offered.

Without `--replay`, the dev server proxies `/ws` to M2 (or to another server selected with
`--server`). The page is bundled with esbuild (K14 in #22).

## M4-3: network client

The only part of the page that talks to the server. Messages: [`contracts/messages.md`](../contracts/messages.md) (#90).

| Part | Files |
|---|---|
| Message types of the phone link and the data for the other parts (plan #26, 3.2): connection state, player info, game state, control record | `src/net/types.ts` |
| Every server message is checked before use; a broken one is dropped and never throws | `src/net/decode.ts` |
| Player key kept in the browser; control numbers that go on after a reload | `src/net/storage.ts` |
| WebSocket, hello and join, controls and "Find me", states, pong, frame rate limit, reconnect with the same key | `src/net/client.ts` |
| Page entry: join, lobby, countdown, drive and results | `src/main.ts`, `src/game.ts`, `index.html` |
| Development server and build | `tools/` |

How the other parts use it:

```ts
const client = new NetClient();                 // ws://<page host>/ws
client.subscribe((e) => { ... });               // connection, welcome, joined, refused, state, net, error
client.hello(name, code); client.join(team);    // M4-1 join and lobby screens
new Controls((c) => client.sendControl(c));     // M4-2; "Find me" → client.findMe()
client.toLocalSeq(lastControlSeq);              // M4-4: the server's number in M4-2's numbering
client.fpsLimit; client.setFps(fps);            // M4-5
```

Coming back: a reload sends the same key, so M2 gives the same player. A link that closes, or
that brings nothing for 3 s (a dead Wi-Fi often does not close the socket), is opened again with
waits of 0.5 s up to 5 s. Only the first message of a link that opened may take up to 17 s: with
a big delay from the network emulator the `welcome` comes late too. A "Find me" pressed while the link is down is sent when it comes back.
If the server did not know the player any more (`welcome` with `returning: false`, for example
after a restart) and sends no `joined` before its first state, the client sends its team again; a server that knows it sends `joined` by itself.
After `refused` (wrong code, full game) or `replaced` (the same player opened on another page)
the client stops.

Control numbers: M4-2 counts from 1 on every page load, but M1 only takes a number bigger than
the last one of the player (#91, open point 2). So the number on the wire is the local number
plus the highest number this key sent before, kept in the browser. `toLocalSeq()` turns the
server's number back, so the page itself only sees the numbers of M4-2.

## Team

Abdullatif Yılmaz, Batuhan Yanar, Ayşe Poyraz, Berk Andaçgil, Selim Barut

## Documents

- Modules and Requirements v2.1: [PDF](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.pdf) · [Markdown](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.md)
- Plan for the 4 December demo: issue #26
