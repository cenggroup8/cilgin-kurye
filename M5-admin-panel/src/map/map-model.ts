import { segmentById } from './city.ts';
import type { AdminState } from '../comm/protocol.ts';
import { serverError } from '../params/paramModel.ts';

// Pure parts of the map clicks (no DOM), so they can be tested.

/** The player (or the player of the package) that is nearest to a place on the map, if one is within `radius` (metres by default). Only players in the game count. */
export function nearestPlayer(
  players: AdminState['deliveryPoints'],
  inGame: ReadonlyMap<number, string>,
  x: number,
  z: number,
  radius = 12,
  distance = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz),
): number | null {
  let best: number | null = null;
  let bestDistance = radius;
  for (const p of players) {
    if (!inGame.has(p.id)) continue;
    const d = distance(p.x, p.z, x, z);
    if (d <= bestDistance) {
      best = p.id;
      bestDistance = d;
    }
  }
  return best;
}

const MAP_ERRORS: Readonly<Record<string, string>> = {
  unknown_player: 'Bu oyuncunun önüne konamaz: oyuncu şu an yolda değil (düşmüş, cezada ya da bağlı değil).',
  unknown_road: 'Bu noktada yol bulunamadı.',
  unknown_lane: 'Bu şerit yok.',
  bad_pos: 'Yol üzerindeki konum geçersiz.',
  bad_length: 'Engel uzunluğu geçersiz (en çok 90 m).',
  already_there: 'Burada aynı türden bir engel zaten var, süresi yenilendi.',
  too_many_obstacles: 'Haritada en çok engel sayısına ulaşıldı. Yenisi için birini silin ya da süresinin dolmasını bekleyin.',
  bad_type: 'Engel türü geçersiz.',
  wrong_phase: 'Engel yalnızca oyun sürerken ya da duraklatılmışken konabilir.',
};

/** Text for an error of an obstacle command. */
export function mapError(error: string): string {
  return MAP_ERRORS[error] ?? serverError(error);
}

/** The name of a road and a lane for the admin, with the way the lane drives. Lanes 1 and 2 go east or south, 3 and 4 back. */
export function roadName(segment: number, lane: number): string {
  if (lane === 0) return `Yol ${segment} · Tüm yol`;
  const east = segmentById(segment)?.dir === 'EW';
  const way = lane <= 2 ? (east ? 'doğuya' : 'güneye') : (east ? 'batıya' : 'kuzeye');
  return `Yol ${segment} · Şerit ${lane}, ${way}`;
}
