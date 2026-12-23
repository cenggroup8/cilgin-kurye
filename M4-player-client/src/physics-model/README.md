# M4 physics model

This local source snapshot comes from the M3 bike physics code at
`1d01d3b` (#138). The phone predictor and replay server share the bike model.
The 3D driving demo feeds it with scripted traffic.

When the game server's physics changes, port any prediction changes here and
run the M4 tests. Keep `assets/city_plan.json` in sync with the contract plan
when its layout changes.
