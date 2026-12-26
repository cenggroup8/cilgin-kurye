import type { Phase } from '../comm/protocol.ts';
import { fieldLabel, toShown } from '../params/paramModel.ts';

// Words and numbers on the page, in one place.

export const PHASE_LABELS: Record<Phase, string> = {
  lobby: 'Lobi', countdown: 'Geri sayım', playing: 'Oyun sürüyor', paused: 'Duraklatıldı', ended: 'Bitti',
};

export const TEAM_NAMES = ['Alelade', 'Über Eats', 'Götür', 'Zigros Yemek'] as const;

/**
 * Team colours for thin marks (lines, dots, borders): the grounds of the logos, with a
 * lighter teal and violet so each one is at least 3:1 on the dark surface. Filled plates use
 * the grounds themselves (admin.css). Colour is never the only mark: the team name is next to it.
 */
export const TEAM_TONES = ['#3fc4d4', '#06be69', '#a88fff', '#ffbc00'] as const;

/** The light and the dark colour of each team, as on the phones and the board (PLAYER_TONES in M4). */
export const PLAYER_TONES = [['#3fc4d4', '#195a62'], ['#7af5b4', '#06be69'], ['#a88fff', '#5d3dbb'], ['#ffbc00', '#c07400']] as const;

export type EventTone = 'info' | 'success' | 'warn' | 'critical' | 'special';

export const EVENT_TONE_LABELS: Record<EventTone, string> = {
  info: 'Bilgi', success: 'Başarılı', warn: 'Uyarı', critical: 'Kritik', special: 'Oyun akışı',
};

/**
 * Events carry only a time and a message, so the colour comes from the wording of the message:
 * an earthquake or a lost board is critical, a refused command is a warning, an accepted one
 * is a success, match start and end are the game flow. Anything else is plain information.
 */
export function eventTone(message: string): EventTone {
  const m = message.toLocaleLowerCase('tr');
  if (/deprem|bağlantısı koptu|bağlı değil/.test(m)) return 'critical';
  if (/· [a-z]+(_[a-z]+)+$|· (timeout|disconnected|not_connected)$|sıfırlanamadı|hata/.test(m)) return 'warn';
  if (/kabul edildi|bağlandı|başlangıç değerlerine döndü/.test(m)) return 'success';
  if (/başladı|bitti|bitirildi|sıfırlandı|süre bitti|baştan/.test(m)) return 'special';
  return 'info';
}

const METRIC_LABELS: Array<[RegExp, (m: RegExpExecArray) => string]> = [
  [/^score\.(\d+)$/, (m) => `Puan (${TEAM_NAMES[Number(m[1])] ?? `takım ${m[1]}`})`],
  [/^net\.(\d+)\.ping_ms$/, (m) => `Ping (oyuncu ${Number(m[1]) + 1})`],
  [/^net\.(\d+)\.jitter_ms$/, (m) => `Jitter (oyuncu ${Number(m[1]) + 1})`],
  [/^net\.(\d+)\.loss_pct$/, (m) => `Kayıp (oyuncu ${Number(m[1]) + 1})`],
  [/^net\.(\d+)\.fps$/, (m) => `Kare hızı (oyuncu ${Number(m[1]) + 1})`],
  [/^traffic\.car_count$/, () => 'NPC araç sayısı'],
  [/^traffic\.npc_speed_mps$/, () => 'NPC ortalama hızı'],
  [/^speed\.mean_mps$/, () => 'Motor ortalama hızı'],
  [/^falls\.total$/, () => 'Toplam düşme'],
  [/^delivery\.time_s$/, () => 'Teslimat süresi'],
  [/^delivery\.distance_m$/, () => 'Teslimat mesafesi'],
  [/^board\.delay_ms$/, () => 'Tahta gecikmesi'],
  [/^board\.loss_pct$/, () => 'Tahta kaybı'],
  [/^board\.accel_g$/, () => 'Tahta ivmesi'],
  [/^quake\.mag$/, () => 'Deprem büyüklüğü'],
];

/** A readable name for a metric. Unknown names are shown as they come. */
export function metricLabel(name: string): string {
  for (const [pattern, label] of METRIC_LABELS) {
    const m = pattern.exec(name);
    if (m) return label(m);
  }
  return name;
}

/** Group of a metric, from the first part of its name. */
export function metricGroup(name: string): string {
  return name.split('.')[0] ?? name;
}

export const GROUP_LABELS: Readonly<Record<string, string>> = {
  score: 'Puan', net: 'Ağ', traffic: 'Trafik', speed: 'Hız', falls: 'Düşme',
  delivery: 'Teslimat', board: 'Tahta', quake: 'Deprem',
};

/** Unit in which a metric is shown, from the end of its name. The server counts speeds in m/s, the page shows km/h. */
export function metricUnit(name: string): string {
  if (name.endsWith('_ms')) return 'ms';
  if (name.endsWith('_pct')) return '%';
  if (name.endsWith('_mps')) return 'km/sa';
  if (name.endsWith('_s')) return 's';
  if (name.endsWith('_m')) return 'm';
  if (name.endsWith('_g')) return 'g';
  if (name.endsWith('.fps')) return 'fps';
  return '';
}

const numbers = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });

export function formatNumber(value: number | undefined, unit = ''): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const text = Math.abs(value) >= 100 ? whole.format(value) : numbers.format(value);
  return unit ? `${text} ${unit}` : text;
}

/** The value of a metric in the unit of the page, with the unit. */
export function formatMetric(name: string, value: number | undefined): string {
  return formatNumber(value === undefined ? undefined : toShown(name, value), metricUnit(name));
}

export function formatClock(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '—:—';
  const s = Math.ceil(Math.max(0, seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const time = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'medium' });

export function formatTime(ms: number): string {
  return time.format(ms);
}

const MARK_LABELS: Readonly<Record<string, string>> = {
  param_reset: 'Parametreler başlangıç değerlerine döndü',
  new_code: 'Yeni oyun kodu',
  reset: 'Oyun sıfırlandı',
  obstacle_add: 'Engel eklendi',
  obstacle_remove: 'Engel kaldırıldı',
  road_close: 'Yol kapatıldı',
  obstacle_ahead: 'Oyuncunun önüne engel',
};

/**
 * Text for a change mark. The match commands keep the labels of the M5-1 top bar
 * (`commandLabel`); known fields use the same label as the parameter form.
 */
export function markLabel(name: string, commandLabel: (name: string) => string): string {
  const fromTopbar = commandLabel(name);
  if (fromTopbar !== name) return fromTopbar;
  if (Object.hasOwn(MARK_LABELS, name)) return MARK_LABELS[name]!;
  return name.includes('.') ? fieldLabel(name, `Parametre ${name}`) : name;
}
