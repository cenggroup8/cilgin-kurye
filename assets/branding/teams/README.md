# Takım logoları

| Takım | Renk | Kare logo | Yatay logo |
|---|---|---|---|
| 0 Alelade | koyu petrol | `alelade.svg` | `alelade-wide.svg` |
| 1 Über Eats | yeşil | `uber-eats.svg` | `uber-eats-wide.svg` |
| 2 Götür | mor | `gotur.svg` | `gotur-wide.svg` |
| 3 Zigros Yemek | sarı | `zigros-yemek.svg` | `zigros-yemek-wide.svg` |

- PNG halleri `png/` klasöründe: kare 1024 × 1024, yatay 2400 × 600. `-wide-clear.png` olanların arka planı saydam.
- Oyun ve admin paneli logoları `teams.css` ile gösterir. Kare logo kutularda, yatay logo takım adının yerinde durur.
- 3D şehirdeki tabela ve kutular `M4-player-client/assets/models/team_logos.png` dosyasını kullanır. Kare bir logo değişirse o resim de yenilenmeli.

## Renkler

Her takım her yerde logosunun zemin rengini kullanır. İki oyuncusu bu rengin açık ve koyu tonuyla ayrılır.

| Takım | Logo zemini | Logo yazısı | Oyuncu, açık ton | Oyuncu, koyu ton |
|---|---|---|---|---|
| Alelade | `#195A62` | `#F9FCFD` | `#3FC4D4` | `#195A62` |
| Über Eats | `#06BE69` | `#000000` | `#7AF5B4` | `#06BE69` |
| Götür | `#5D3DBB` | `#FFD209` | `#A88FFF` | `#5D3DBB` |
| Zigros Yemek | `#FFBC00` | `#FFFFFF` | `#FFBC00` | `#C07400` |

Aynı renkler `colors.json` dosyasında da var. Oyun bu dosyayı okumaz. Bir renk değişirse şu yerler de değişmeli:

- Oyun: `M4-player-client/src/scene/pose.ts`, `src/screens/lobby-model.ts`, `lobby.css`, `end.css`, `hud/hud.css`,
  `assets/couriers.svg`, `assets/winners.svg`
- Admin paneli: `M5-admin-panel/src/admin.css`, `src/map/city.ts`, `src/ui/format.ts`
- LED tahta: `server/src/board.ts`, `M6-led-board` içindeki iki `board_renderer.cpp`. LED koyu petrolü gösteremez,
  orada Alelade mavidir (mağaza 0, 80, 255). Götür pembeye yakın mordur (mağaza 255, 45, 234), tahtaya bakılarak seçildi.
  Öteki takımlar logo renginin parlak hali.
