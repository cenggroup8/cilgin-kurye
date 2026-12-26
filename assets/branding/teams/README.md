# Takım logoları

| Takım | Renk | Kare logo | Yatay logo |
|---|---|---|---|
| 0 Alelade | mavi | `alelade.svg` | `alelade-wide.svg` |
| 1 Über Eats | yeşil | `uber-eats.svg` | `uber-eats-wide.svg` |
| 2 Götür | mor | `gotur.svg` | `gotur-wide.svg` |
| 3 Zigros Yemek | sarı | `zigros-yemek.svg` | `zigros-yemek-wide.svg` |

- PNG halleri `png/` klasöründe: kare 1024 × 1024, yatay 2400 × 600. `-wide-clear.png` olanların arka planı saydam.
- Oyun ve admin paneli logoları `teams.css` ile gösterir. Kare logo kutularda, yatay logo takım adının yerinde durur.
- 3D şehirdeki tabela ve kutular `M4-player-client/assets/models/team_logos.png` dosyasını kullanır. Kare bir logo değişirse o resim de yenilenmeli.

## Renkler

| Takım | Logo zemini | Logo yazısı | Puan çubuğunda logonun altı |
|---|---|---|---|
| Alelade | `#195A62` | `#F9FCFD` | `#1B616E` |
| Über Eats | `#06BE69` | `#000000` | `#0FAE3E` |
| Götür | `#5D3DBB` | `#FFD209` | `#8424DC` |
| Zigros Yemek | `#FFBC00` | `#FFFFFF` | `#FFC408` |

Aynı renkler `colors.json` dosyasında da var. Oyun bu dosyayı okumaz: puan çubuğunun rengi
`M4-player-client/src/screens/hud/hud.css` içinde. Motor, harita ve LED tahta takımın eski rengini kullanır.
