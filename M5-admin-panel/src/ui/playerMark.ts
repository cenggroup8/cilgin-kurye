import type { RosterPlayer } from './roster.ts';

/** What stands in the mark of a player: the first letter of a person, the number of a bot or of a player without a name ("Bot 5", "Oyuncu 5"). */
export function markText(player: Pick<RosterPlayer, 'id' | 'name' | 'bot'>): string {
  const name = player.name.trim();
  if (player.bot || /^Oyuncu \d+$/.test(name)) return /\d+/.exec(name)?.[0] ?? String(player.id + 1);
  return [...name][0]?.toLocaleUpperCase('tr') ?? String(player.id + 1);
}

/** Whether dark text is read better than light text on this colour (#rrggbb). */
export function darkTextOn(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((k) => {
    const c = parseInt(color.slice(k, k + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.17;
}

/** A player as on the map: a disc in the player's colour, for a bot a square one. */
export function playerMark(player: Pick<RosterPlayer, 'id' | 'name' | 'bot'>, color: string): Element {
  const mark = document.createElement('span');
  mark.className = player.bot ? 'player-mark is-bot' : 'player-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.style.setProperty('--mark', color);
  mark.style.color = darkTextOn(color) ? 'var(--ink)' : 'var(--cream)';
  mark.textContent = markText(player);
  return mark;
}
