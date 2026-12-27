import type { DropdownOption } from './dropdown.ts';

/** Where an earthquake can be: the whole board (-1) or one of its nine parts, row by row from the north-west. */
export const QUAKE_ZONES: ReadonlyMap<number, string> = new Map([
  [-1, 'Tüm tahta'],
  [0, 'Kuzeybatı'], [1, 'Kuzey'], [2, 'Kuzeydoğu'],
  [3, 'Batı'], [4, 'Merkez'], [5, 'Doğu'],
  [6, 'Güneybatı'], [7, 'Güney'], [8, 'Güneydoğu'],
]);

/** A small board with the part of the earthquake in red. */
function zoneMark(zone: number): Element {
  const mark = document.createElement('span');
  mark.className = 'zone-mark';
  mark.setAttribute('aria-hidden', 'true');
  for (let k = 0; k < 9; k++) {
    const part = document.createElement('i');
    part.classList.toggle('on', zone === -1 || zone === k);
    mark.append(part);
  }
  return mark;
}

export const zoneOptions = (): DropdownOption[] =>
  [...QUAKE_ZONES].map(([zone, label]) => ({ value: String(zone), label, mark: () => zoneMark(zone) }));
