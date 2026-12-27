// The drop-down list of the panel, in place of the native <select>: the same look on every computer,
// and a picture beside every choice. It works with the mouse, a finger and the keyboard (arrows,
// Home, End, Enter, Escape, or the first letters). The focus stays on the button while it is open.

import { Check, ChevronDown, createElement } from 'lucide';

export interface DropdownOption {
  value: string;
  label: string;
  /** Small text at the end of the row. */
  detail?: string;
  /** A picture before the label. Called for the row and for the button. */
  mark?: () => Element;
}

export interface Dropdown {
  element: HTMLElement;
  /** '' when nothing is chosen. A value that is not in the list is not taken. */
  value: string;
  disabled: boolean;
  /** Changes the list. The choice stays when it is still in it; else nothing is chosen, or the first when there is no placeholder. */
  setOptions(options: readonly DropdownOption[]): void;
  open(): void;
}

export interface DropdownSettings {
  /** What is chosen here, for screen readers. */
  label: string;
  options?: readonly DropdownOption[];
  value?: string;
  /** The text while nothing is chosen. Without it the first option is chosen from the start. */
  placeholder?: string;
  /** Only when the admin chooses, not when the code sets `value`. */
  onChange?(value: string): void;
}

/** The row that a key goes to, or null when the key does not move in the list. */
export function rowForKey(key: string, active: number, count: number): number | null {
  if (count === 0) return null;
  switch (key) {
    case 'ArrowDown': return Math.min(active + 1, count - 1);
    case 'ArrowUp': return active < 0 ? count - 1 : Math.max(active - 1, 0);
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/** The row whose label begins with the typed letters. One letter again and again goes to the next such row. */
export function rowForText(labels: readonly string[], typed: string, active: number): number | null {
  const low = (s: string) => s.toLocaleLowerCase('tr');
  const text = low(typed);
  const same = [...text].every((c) => c === text[0]);
  const wanted = same ? text.slice(0, 1) : text;
  for (let k = 0; k < labels.length; k++) {
    const row = (Math.max(active, 0) + (same ? 1 : 0) + k) % labels.length;
    if (low(labels[row]!).startsWith(wanted)) return row;
  }
  return null;
}

/** Where the list goes: under the button, or above it when there is more room, always inside the window. */
export function placeList(
  button: { left: number; top: number; bottom: number; width: number },
  list: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number; maxHeight: number } {
  const gap = 6;
  const edge = 8;
  const below = view.height - button.bottom - gap - edge;
  const above = button.top - gap - edge;
  const up = list.height > below && above > below;
  const maxHeight = Math.max(up ? above : below, 96);
  const height = Math.min(list.height, maxHeight);
  const left = Math.max(edge, Math.min(button.left, view.width - list.width - edge));
  return { left, top: up ? button.top - gap - height : button.bottom + gap, maxHeight };
}

let lists = 0;

export function createDropdown(settings: DropdownSettings): Dropdown {
  const id = `dropdown-${++lists}`;
  const element = document.createElement('div');
  element.className = 'dropdown';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dropdown-button';
  button.setAttribute('role', 'combobox');
  button.setAttribute('aria-label', settings.label);
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', id);
  const face = document.createElement('span');
  face.className = 'dropdown-face';
  button.append(face, createElement(ChevronDown, { class: 'dropdown-arrow', 'aria-hidden': 'true' }));
  const list = document.createElement('ul');
  list.id = id;
  list.className = 'dropdown-list';
  list.popover = 'auto'; // over everything else, and a click beside it closes it
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', settings.label);
  button.popoverTargetElement = list;
  element.append(button, list);

  let options: readonly DropdownOption[] = [];
  let value = '';
  let active = -1;
  let typed = '';
  let typedAt = 0;
  const isOpen = () => button.getAttribute('aria-expanded') === 'true';

  function text(className: string, content: string): HTMLElement {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = content;
    return span;
  }

  function showFace(): void {
    const chosen = options.find((o) => o.value === value);
    face.replaceChildren(...(chosen?.mark ? [chosen.mark()] : []), text('dropdown-label', chosen?.label ?? settings.placeholder ?? '—'));
    button.classList.toggle('is-empty', !chosen);
  }

  function setActive(row: number): void {
    active = row;
    [...list.children].forEach((li, k) => li.classList.toggle('is-active', k === row));
    const li = list.children[row];
    if (!li) return button.removeAttribute('aria-activedescendant');
    button.setAttribute('aria-activedescendant', li.id);
    li.scrollIntoView({ block: 'nearest' });
  }

  function showRows(): void {
    list.replaceChildren(...options.map((o, k) => {
      const li = document.createElement('li');
      li.id = `${id}-${k}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(o.value === value));
      li.append(...(o.mark ? [o.mark()] : []), text('dropdown-label', o.label));
      if (o.detail) li.append(text('dropdown-detail', o.detail));
      li.append(createElement(Check, { class: 'dropdown-check', 'aria-hidden': 'true' }));
      li.addEventListener('click', () => choose(k));
      li.addEventListener('pointermove', () => { if (active !== k) setActive(k); });
      return li;
    }));
  }

  function place(): void {
    const box = button.getBoundingClientRect();
    list.style.minWidth = `${box.width}px`;
    list.style.maxHeight = '';
    const at = placeList(box, { width: list.offsetWidth, height: list.offsetHeight }, { width: innerWidth, height: innerHeight });
    list.style.left = `${at.left}px`;
    list.style.top = `${at.top}px`;
    list.style.maxHeight = `${at.maxHeight}px`;
  }

  function choose(row: number): void {
    const option = options[row];
    list.hidePopover();
    if (!option || option.value === value) return;
    value = option.value;
    showFace();
    showRows();
    settings.onChange?.(value);
  }

  function open(): void {
    if (!isOpen() && !button.disabled && element.isConnected) list.showPopover();
  }

  /** The list stays at its button while the page moves, and closes when the button is out of sight. */
  const moved = () => {
    const box = button.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) list.hidePopover();
    else place();
  };
  const scrolled = (e: Event) => { if (e.target instanceof Node && e.target.contains(button)) moved(); };
  list.addEventListener('beforetoggle', (e) => {
    const opens = (e as ToggleEvent).newState === 'open';
    button.setAttribute('aria-expanded', String(opens));
    // Already here, so that a key pressed right after the opening moves from the chosen row.
    setActive(opens ? options.findIndex((o) => o.value === value) : -1);
    if (opens) {
      window.addEventListener('scroll', scrolled, true);
      window.addEventListener('resize', moved);
    } else {
      list.classList.remove('is-placed');
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', moved);
    }
  });
  list.addEventListener('toggle', () => { // now it has a size
    if (!isOpen()) return;
    place();
    setActive(active);
    list.classList.add('is-placed');
  });
  // A press on a row must not take the focus from the button.
  list.addEventListener('pointerdown', (e) => e.preventDefault());
  list.addEventListener('mousedown', (e) => e.preventDefault());
  button.addEventListener('blur', () => { if (isOpen()) list.hidePopover(); });

  button.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (!isOpen()) return;
      e.stopPropagation(); // Escape closes the list only, it does not put the tool of the map away
      e.preventDefault();
      list.hidePopover();
      return;
    }
    const letter = e.key.length === 1 && e.key !== ' ';
    if ((e.key === 'Enter' || e.key === ' ') && isOpen()) {
      e.preventDefault();
      choose(active);
      return;
    }
    let row = rowForKey(e.key, active, options.length);
    if (letter) {
      typed = e.timeStamp - typedAt > 800 ? e.key : typed + e.key;
      typedAt = e.timeStamp;
      row = rowForText(options.map((o) => o.label), typed, active);
    }
    if (row === null) return;
    e.preventDefault();
    if (!isOpen()) {
      open();
      return;
    }
    setActive(row);
  });

  const dropdown: Dropdown = {
    element,
    get value() { return value; },
    set value(next: string) {
      if (next !== '' && !options.some((o) => o.value === next)) return;
      value = next;
      showFace();
      showRows();
    },
    get disabled() { return button.disabled; },
    set disabled(off: boolean) {
      if (off && isOpen()) list.hidePopover();
      button.disabled = off;
    },
    setOptions(next) {
      const was = options[active]?.value;
      options = next;
      if (!options.some((o) => o.value === value)) value = settings.placeholder === undefined ? options[0]?.value ?? '' : '';
      showFace();
      showRows();
      if (isOpen()) {
        place();
        setActive(options.findIndex((o) => o.value === was));
      }
    },
    open,
  };
  dropdown.setOptions(settings.options ?? []);
  if (settings.value !== undefined) dropdown.value = settings.value;
  return dropdown;
}
