# Courier simulation (uncut board)

Not the game program: a show for the board with uncut strips that also proves the measured
LED map (`M6-led-board/firmware/src/led/led_map_data_uncut.h`) puts every road where it is.

```
pio run -d tools/courier_sim -t upload
```

- `yaris` (default), a delivery race: each team (blue, green, purple, yellow) has a blinking
  parcel on a road. Its two couriers race to it on the shortest way and drive around closed
  roads (dim red, crawling), or slowly through them when there is no other way. A delivery
  sends a ring of light over the board. After a minute the leading team's colour washes over
  the board from its store and the score starts again. Scores go to the serial port.
- `serbest`: couriers drive at random.

The empty roads stay dark; the stores glow in their team colour; the crossing LEDs light when
a courier passes.

Serial 115200: `mod yaris|serbest`, `kurye <1-16>`, `hiz <10-400>` (percent),
`parlaklik <5-100>`, `durum`. Chain A on GPIO16, chain B on GPIO17, current estimate kept
under 3 A.
