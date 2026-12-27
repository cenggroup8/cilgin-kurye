import type { Parameter } from '../comm/protocol.ts';

// Form layout and checks for the parameter manager (M5-2).
// Everything here comes from the parameter list that M1-5 (#61) sends, so a new
// parameter needs no page code: it gets a place from its group and its name.

/** Order of the groups on the page (v2.1 section 9.5). Unknown groups come after them. */
export const GROUP_ORDER = ['game', 'obstacles', 'players', 'physics', 'quake', 'net', 'board'] as const;

export const GROUP_LABELS: Readonly<Record<string, string>> = {
  game: 'Oyun', obstacles: 'Engeller', players: 'Oyuncular', physics: 'Fizik',
  quake: 'Deprem', net: 'Ağ', board: 'Tahta bağlantısı',
};

const ROW_LABELS: Readonly<Record<string, string>> = {
  heavy_traffic: 'Yoğun trafik', road_work: 'Yol çalışması', accident: 'Kaza', puddle: 'Su birikintisi',
  board: 'Tahta',
};

const COLUMN_LABELS: Readonly<Record<string, string>> = {
  rate_per_min: 'Kendiliğinden çıkma (dakikada)', duration_s: 'Yolda kalma (s)', speed_mps: 'Hız sınırı (km/sa)', effect: 'Etki (0–1)',
  far_chance: 'Uzak nokta olasılığı', speed_factor: 'Hız çarpanı',
  'up.delay_ms': '↑ Gecikme (ms)', 'up.jitter_ms': '↑ Dalgalanma (ms)', 'up.loss_pct': '↑ Kayıp (%)',
  'down.delay_ms': '↓ Gecikme (ms)', 'down.jitter_ms': '↓ Dalgalanma (ms)', 'down.loss_pct': '↓ Kayıp (%)',
  fps_limit: 'Kare hızı sınırı',
};

const FIELD_LABELS: Readonly<Record<string, string>> = {
  'game.bots': 'Başlangıçta boş yerleri dolduran bot sayısı',
  'game.team_size': 'Takım başına oyuncu (1: 4 kişilik, 2: 8 kişilik oyun), yalnız lobide',
  'game.penalty_s': 'Düşme sonrası ceza süresi (s)',
  'game.delivery_base': 'Teslimat başına temel puan',
  'game.delivery_bonus': 'Tahmini yolculuk süresinin saniye başına ek puanı',
  'game.delivery_radius_m': 'Teslimat alanı yarıçapı (m)',
  'game.queue_size': 'Bir takımın kuyruğunda bekleyebilecek paket sayısı',
  'game.queue_start': 'Oyun başında kuyruktaki paket sayısı',
  'game.queue_every_s': 'Her kuyruğa yeni paket gelme aralığı (s)',
  'game.compass': 'Telefonda hedefi gösteren yön oku (0 kapalı, 1 açık)',
  'physics.top_speed_mps': 'Motosikletin azami hızı (km/sa)',
  'physics.grip': 'Normal yolda tutuş',
  'physics.grip_puddle': 'Su birikintisinde tutuş',
  'physics.fall_speed_mps': 'Motosikleti düşüren çarpışma hızı (km/sa)',
  'physics.npc_count': 'Trafikteki araç sayısı',
  'physics.npc_speed_mps': 'Trafik aracının açık yoldaki hızı (km/sa)',
  'physics.npc_hit_stop_s': 'Çarpışma sonrası trafik aracının durma süresi (s)',
  'physics.bot_skill': 'Bot becerisi (0 düşük, 1 yüksek)',
  'quake.strength': 'Deprem şiddeti çarpanı',
  'quake.min_magnitude': 'En küçük deprem büyüklüğü (daha zayıfı buna yükseltilir)',
  'quake.radius_per_mag_m': 'Şiddet kademesi başına etki yarıçapı (m)',
  'quake.duration_s': 'Deprem süresi (s)',
  'quake.road_close_s': 'Deprem sonrası yolun kapalı kalma süresi (s)',
  'quake.hit_gap_s': 'Depremden sonra vuruşların sayılmadığı süre (s)',
  'quake.grip': 'Deprem bölgesinde yol tutuşu',
  'board.state_hz': 'Tahtaya saniyede gönderilen durum sayısı',
  'board.brightness': 'LED parlaklığı',
  'board.max_ma': 'LED akım sınırı (mA)',
  'board.hit_sensor': 'Tahta sensörü (0 kapalı, 1 açık)',
};

export function fieldLabel(name: string, fallback = name): string {
  return Object.hasOwn(FIELD_LABELS, name) ? FIELD_LABELS[name]! : fallback;
}

/** Where one parameter goes: a single field, or a cell of a table (row × column). */
export type Place =
  | { kind: 'field'; section: string }
  | { kind: 'cell'; section: string; row: string; column: string };

/**
 * `net.<p>.<rest>`: a row for each player in the network table.
 * `board.up.*` and `board.down.*`: the board link gets its own row in the same table,
 * so delay, jitter and loss for every link are side by side (#49).
 * `<group>.<row>.<field>`: one table per group, for example obstacles × type.
 * Any other name is a single field in its group.
 */
export function placeOf(param: Parameter): Place {
  const parts = param.name.split('.');
  if (parts[0] === 'board' && (parts[1] === 'up' || parts[1] === 'down') && parts.length === 3) {
    return { kind: 'cell', section: 'net', row: 'board', column: `${parts[1]}.${parts[2]}` };
  }
  if (parts.length >= 3 && parts[0] === param.group) {
    return { kind: 'cell', section: param.group, row: parts[1], column: parts.slice(2).join('.') };
  }
  return { kind: 'field', section: param.group };
}

export interface Table {
  rows: string[];
  columns: string[];
  cells: Map<string, Parameter>;
}

export interface Section {
  group: string;
  fields: Parameter[];
  table?: Table;
}

export function cellKey(row: string, column: string): string {
  return `${row}\u0000${column}`;
}

/** Splits the list into sections in page order. The order inside a section is the list order. */
export function layout(list: readonly Parameter[]): Section[] {
  const sections = new Map<string, Section>();
  const section = (group: string) => {
    let s = sections.get(group);
    if (!s) sections.set(group, s = { group, fields: [] });
    return s;
  };
  for (const group of GROUP_ORDER) section(group);
  for (const param of list) {
    const place = placeOf(param);
    const s = section(place.section);
    if (place.kind === 'field') {
      s.fields.push(param);
      continue;
    }
    s.table ??= { rows: [], columns: [], cells: new Map() };
    if (!s.table.rows.includes(place.row)) s.table.rows.push(place.row);
    if (!s.table.columns.includes(place.column)) s.table.columns.push(place.column);
    s.table.cells.set(cellKey(place.row, place.column), param);
  }
  return [...sections.values()].filter((s) => s.fields.length > 0 || s.table);
}

export function groupLabel(group: string): string {
  return GROUP_LABELS[group] ?? group;
}

export function rowLabel(section: string, row: string): string {
  if (Object.hasOwn(ROW_LABELS, row)) return ROW_LABELS[row];
  if (/^\d+$/.test(row) && (section === 'net' || section === 'players')) return `Oyuncu ${Number(row) + 1}`;
  return row;
}

export function columnLabel(column: string): string {
  return COLUMN_LABELS[column] ?? column;
}

/**
 * The server counts speeds in m/s (`..._mps`), the phone shows km/h. The page shows and takes km/h
 * too, so the top speed set here is the number at the end of the dial of the phone.
 */
const KMH_PER_MPS = 3.6;
const isSpeed = (name: string) => name.endsWith('_mps');
/** Two decimals of km/h and five of m/s: what was typed comes back the same, 37 and not 37.0001. */
const rounded = (value: number, decimals: number) => Number(value.toFixed(decimals));

/** A value of the server in the unit of the page. */
export function toShown(name: string, value: number): number {
  return isSpeed(name) ? rounded(value * KMH_PER_MPS, 2) : value;
}

/** A value of the page in the unit of the server. */
export function toServer(name: string, shown: number): number {
  return isSpeed(name) ? rounded(shown / KMH_PER_MPS, 5) : shown;
}

/** The parameter with its value and limits in the unit of the page. */
export function shownParam(param: Parameter): Parameter {
  if (!isSpeed(param.name)) return param;
  return { ...param, value: toShown(param.name, param.value), min: toShown(param.name, param.min), max: toShown(param.name, param.max) };
}

export type Check = { ok: true; value: number } | { ok: false; error: string };

/**
 * The same checks as M1-5 (`ParamRegistry.check`), done before sending, so a wrong
 * value never leaves the page. A comma is taken as the decimal point.
 */
export function checkValue(param: Parameter, raw: string): Check {
  const text = raw.trim().replace(',', '.');
  const value = text === '' ? NaN : Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: 'Sayı girin' };
  if (param.integer && !Number.isInteger(value)) return { ok: false, error: 'Tam sayı girin' };
  if (value < param.min || value > param.max) {
    return { ok: false, error: `${formatValue(param, param.min)} ile ${formatValue(param, param.max)} arasında olmalı` };
  }
  return { ok: true, value };
}

/** Step for the number input: 1 for whole numbers, otherwise about a hundredth of the range. */
export function stepOf(param: Parameter): number {
  if (param.integer) return 1;
  const range = param.max - param.min;
  if (!(range > 0)) return 0.01;
  return 10 ** Math.floor(Math.log10(range / 100));
}

/**
 * The value a slider stands for at a place of its thumb: a round number of about a hundredth of the range
 * (7.2–216 km/h gives 8, 9, 10 and not 8.2, 9.2), and exactly the limit at both ends.
 */
export function snapToSlider(param: Parameter, value: number): number {
  const step = Math.max(stepOf(param), 10 ** Math.floor(Math.log10((param.max - param.min) / 100 || 1)));
  const snapped = Number((Math.round(value / step) * step).toPrecision(6));
  return value >= param.max ? param.max : value <= param.min ? param.min : Math.min(param.max, Math.max(param.min, snapped));
}

/** How much of the slider is gold, for `--fill`. */
export function fillOf(value: number, min: number, max: number): string {
  return `${Math.min(100, Math.max(0, ((value - min) / (max - min || 1)) * 100))}%`;
}

export function formatValue(param: Parameter, value: number): string {
  if (param.integer) return String(Math.round(value));
  return String(Number(value.toPrecision(6)));
}

const SERVER_ERRORS: Readonly<Record<string, string>> = {
  unknown_param: 'Sunucu bu parametreyi tanımıyor',
  bad_value: 'Sunucu değeri kabul etmedi (geçersiz sayı)',
  out_of_range: 'Sunucu değeri sınır dışı buldu',
  bad_args: 'Sunucu komutu kabul etmedi',
  owner_not_connected: 'Bu parametrenin modülü bağlı değil',
  wrong_phase: 'Bu aşamada değiştirilemez',
  not_in_lobby: 'Yalnız lobide değiştirilebilir',
  team_too_big: 'Bir takımda bundan fazla oyuncu var',
  unknown_command: 'Sunucu bu komutu tanımıyor',
  // From the M2 check before M1 (contracts/messages.md, "Error reasons").
  bad_field: 'Komutta eksik ya da hatalı bir alan var',
  too_big: 'Komut sunucunun sınırından büyük',
  too_many: 'Çok sık komut gönderildi, biraz bekleyin',
  timeout: 'Sunucu cevap vermedi',
  not_connected: 'Sunucuya bağlı değil',
  disconnected: 'Bağlantı kesildi',
};

/** Text for an error that the server sent back for a command. */
export function serverError(error: string): string {
  return SERVER_ERRORS[error] ?? `Sunucu hatası: ${error}`;
}
