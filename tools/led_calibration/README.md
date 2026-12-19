# LED calibration

For the uncut board: 6 horizontal strips chained on one data pin (chain A), 6 vertical strips on
a second pin (chain B), each strip about 86 LEDs, as a snake. The strips do not all have the
same length, so the program needs a map from the game's roads to the chain index of each LED.
This tool makes that map with the LEDs themselves.

- `firmware/`: ESP32 program. It shows only what the PC sends over serial (115200 baud).
- `index.html`: the calibration page. It talks to the ESP32 with Web Serial (Chrome or Edge,
  open the file directly). It also has a simulated board for trying it without the ESP32.

```
pio run -d tools/led_calibration/firmware -t upload
```

Close every serial monitor before you connect the page: only one program can hold the port.

## Steps

1. **Strip ends.** For each strip in chain order, move the white cursor (arrow keys, Shift for
   10) until the green part ends on the last LED of the strip, then press Enter. The next strip
   starts on the LED after it. Set each strip's place (row or column) and data direction to what
   the board shows: the red LED is the strip's first LED.
2. **Crossings.** For each strip, put the white LED on each of the 6 places where a strip of the
   other direction crosses it. Blue shows the matching LED on the crossing strip.
3. **Try.** Click a road or a crossing on the drawing and check the board. "Renk geçişi" colours
   every strip from red (west / north) to violet; a strip the other way round has a wrong
   direction.
4. **Configuration.** Copy or download `led_calibration.h` and `led_calibration.json`. The page
   keeps the calibration in the browser and loads the JSON again.

## Output

`led_calibration.h` (namespace `calib`):

| Name | Content |
|---|---|
| `kChainLeds[2]` | LEDs to send on chain A and B |
| `kRows[6]`, `kCols[6]` | each strip: chain, first, last, direction, LED at each of its 6 crossings |
| `kSegments[60]` | the LEDs between two crossings, numbered as in `contracts/city_plan.json`: `h_r_c` = r*5+c, `v_r_c` = 30+r*6+c |
| `kNodes[6][6]` | at each crossing, the LED of the row strip and of the column strip |
| `ledOnSegment(s, t)` | chain index of the LED at place t (0 at node a, west or north; 1 at node b) of segment s |

## Serial protocol

One command per line. `?` answers `kalibrasyon 1 640`. `n a b` LEDs per chain, `c` all off,
`p ch i r g b` one LED, `f ch i0 i1 r g b` a range, `o grb|rgb`, `a mA` current limit,
`pin a b` data pins, `s` sends the frame and answers `ok`. A wrong line answers `hata <line>`.
While a frame goes out (up to 20 ms) the ESP32 cannot receive, so send nothing after `s` until
`ok` arrives.

Checked: the firmware on the ESP32 (commands, errors, frames) and the page with the simulated
board (all 60 roads and 36 crossings came out right). The page has not been used with Web Serial
on the real LEDs yet.
