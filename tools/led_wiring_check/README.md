# LED wiring check

Shows how the strips of a board are really connected. The same data goes to every usable
output pin: 12 blocks of 86 LEDs; block n starts with n white LEDs, then has its own colour
(red, green, blue, yellow, purple, cyan, then again).

```
pio run -d tools/led_wiring_check -t upload
```

| What the strips show | Meaning |
|---|---|
| Every strip: 1 white, then red | All DIN wires are joined to one data line. The strips cannot be driven one by one. |
| Different white counts and colours | The strips are chained DOUT to DIN, in the order of the white counts. |
| A strip stays dark | No data or no power reaches its first LED. |

The white LEDs are at the data input end. Disconnect motors first. Builds with
`espressif32 @ 8.0.0`; not tried on a board yet.
