# LED chain test

For a board wired as two chains: the 6 horizontal strips DOUT to DIN on one data pin, the 6
vertical strips on a second one, 86 LEDs each. Not the board program.

```
pio run -d tools/led_chain_test -t upload
pio device monitor -d tools/led_chain_test
```

Defaults: horizontal chain on GPIO16, vertical on GPIO17, both as a snake, 4000 mA. It starts
with 8 couriers driving the grid. Commands (Turkish, `yardim` lists them): `kurye`,
`gokkusagi`, `arti`, `sira`, solid colours, `pin a b`, `ters y2`, `duzen grb|rgb`, `akim <mA>`,
`durum`, `sil`.

Power: join every strip's GND, the supply minus and the ESP32 GND. LED current must not return
through the ESP32 board. Builds with `espressif32 @ 8.0.0`; not checked on the LEDs yet.
