# Courier simulation (uncut board)

Couriers drive over the roads of the board with uncut strips, with a fading tail, and turn at
the crossings (also lighting the crossing LEDs). The empty roads stay dark; the four stores
glow in their team colour. Not the game program: it shows that the measured LED map
(`M6-led-board/firmware/src/led/led_map_data_uncut.h`) puts every road where it is.

```
pio run -d tools/courier_sim -t upload
```

Serial 115200: `kurye <1-16>` couriers, `hiz <10-400>` speed in percent,
`parlaklik <5-100>` brightness, `durum`. Chain A on GPIO16, chain B on GPIO17, current
estimate kept under 3 A.
