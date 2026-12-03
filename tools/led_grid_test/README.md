# LED grid test

A bring-up program for a board wired as 6 horizontal and 6 vertical WS2812B strips of 86 LEDs,
each strip with its own data pin. It is **not** the board program: the firmware in
`M6-led-board/firmware` drives the planned layout of `M6-led-board/hardware/strip_layout.json`
(two chains, 788 LEDs) on GPIO16 and GPIO17.

The data pins do not have to be known. `kur` lights one pin after the other; type the name of
the strip that is lit (`y1`..`y6` horizontal from the top, `d1`..`d6` vertical from the left,
`-` for none). The mapping stays in flash.

```
pio run -d tools/led_grid_test -t upload
pio device monitor -d tools/led_grid_test
```

Commands (in Turkish, `yardim` lists them): `kur`, `ayarla y1 16`, `harita`, `ters y1`,
`sira`, `gokkusagi`, `arti`, `mavi`, `kirmizi`, `yesil`, `beyaz`, `kapat`, `renk r g b`,
`duzen grb|rgb`, `akim <mA>`, `sil`.

The current estimate is limited to 4000 mA until `akim` changes it. The strips need their own
5 V supply with its ground joined to the ESP32 ground. Do not run it with motors connected:
a solid colour is sent to every usable output pin.

Builds with `espressif32 @ 8.0.0`. Uploaded to a board; the mapping and the animations are not
checked by eye yet.
