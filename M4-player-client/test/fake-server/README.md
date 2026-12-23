# Player controls demo

Use Node 24 or later. From this directory, run `npm ci` and `npm run demo`. Open
`http://localhost:5174` on a computer or use the computer's LAN address on a phone.
Join with the code `123456`. The server prints each accepted input, its sequence
number and the time since the previous input (`dt_ms`). Hold two controls at
once on a phone or use the arrow keys or WASD.

`npm run demo -- --delay-ms 150 --loss 0.2` delays or drops gameplay messages
in both directions. Join and ping still work. Set `--port` to use another port.

The fake server uses the MessagePack phone messages in
[`contracts/messages.md`](../../../contracts/messages.md) over `/ws`.
It restores the player number and team when the same key reconnects.
Only one player can connect at a time. After disconnecting, the same player can
resume or another player can start a fresh match. The full M4 replay also lets
the player keep obstacles on screen and set network conditions. The `s` field uses the game state
from M1-1, including each player's pose, delivery target and last accepted
control in `players[].control.seq`.

To hook up a game screen, give its four buttons the `data-control` values
`left`, `right`, `throttle` and `brake`. Use `touch-action: none` on those buttons.
Bind the game container with `bindControls()` and pass `Controls` a callback
that sends the numbered sample through M4-3. Unbind and stop the controls
when leaving the game. A prediction tick can call `publish()` to send the
same freshly numbered sample to the network and predictor.

Run `npm test` and `npm run typecheck` here.
