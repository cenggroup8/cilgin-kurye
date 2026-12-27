import './params.css';
import type { AdminConnection } from '../comm/connection.ts';
import type { Parameter } from '../comm/protocol.ts';
import {
  cellKey, checkValue, columnLabel, fieldLabel, fillOf, formatValue, groupLabel, layout, rowLabel, serverError, shownParam, snapToSlider, stepOf, toServer, toShown,
  type Section,
} from './paramModel.ts';
import { historyPopup, ParamHistory } from './paramHistory.ts';

// Parameter manager (M5-2): builds the forms from the parameter list,
// checks a value before it is sent and shows the answer of the server.

interface Field {
  /** In the unit of the page (`shownParam`): speeds are in km/h. */
  param: Parameter;
  input: HTMLInputElement;
  /** The same value as the box. Dragging it only fills the box: the value goes out when the thumb is let go. */
  slider: HTMLInputElement;
  note: HTMLElement;
  /** The tick and the cross: only for a typed value that is not sent yet. The slider needs none. */
  actions: HTMLElement;
  confirm: HTMLButtonElement;
  /** The value in the box was typed, not chosen with the slider. */
  typed: boolean;
  /** A value was sent and the reply has not come yet. */
  sending: boolean;
  /** Another value was given in the meantime: it goes out after the reply. */
  again: boolean;
}

export interface ParamsHandle {
  /** The names of the players for the rows "Oyuncu 1" … of the network and player tables. */
  setPlayerNames(names: ReadonlyMap<number, string>): void;
  /** Shows only the parameters whose name or label has every word of the query. */
  filter(query: string): number;
  dispose(): void;
}

function actionButton(text: string, label: string, className: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `param-action ${className}`;
  button.textContent = text;
  button.title = label;
  button.setAttribute('aria-label', label);
  return button;
}

export interface ParamsOptions {
  /** Only these parameters are shown (the network page and the parameter page split the list). */
  include?: (param: Parameter) => boolean;
  /** Groups that are open when the forms are built. Default: the game group. */
  open?: readonly string[];
}

/** The parameters of the network page: the network emulator of every phone and of the board link, and the frame rate limits. */
export function isNetworkParam(param: Parameter): boolean {
  return param.group === 'net' || /^board\.(up|down)\./.test(param.name);
}

export function bindParams(connection: AdminConnection, root: HTMLElement, options: ParamsOptions = {}): ParamsHandle {
  const fields = new Map<string, Field>();
  /** The row heads of the player tables, by player number, to write the names in. */
  const playerHeads = new Map<number, HTMLElement[]>();
  const history = new ParamHistory();
  const popup = historyPopup();
  /** The parameter under the pointer or with the focus, and its row or cell. */
  let watched: { name: string; holder: HTMLElement } | null = null;
  let names: ReadonlyMap<number, string> = new Map();
  let connected = false;
  let query = '';

  function setNote(field: Field, text: string, kind: 'error' | 'info' | '') {
    field.note.textContent = text;
    field.note.dataset.kind = kind;
    field.input.setAttribute('aria-invalid', String(kind === 'error'));
  }

  function showValue(field: Field) {
    field.input.value = formatValue(field.param, field.param.value);
    syncSlider(field);
  }

  /** The thumb goes where the box says. While the box holds no number that is allowed, it stays. */
  function syncSlider({ param, input, slider }: Field) {
    const check = checkValue(param, input.value);
    if (!check.ok) return;
    slider.value = String(check.value);
    slider.style.setProperty('--fill', fillOf(check.value, param.min, param.max));
  }

  /** The box holds a value that differs from the one in force: a change that is not sent yet. */
  function isPending(field: Field): boolean {
    return field.input.value.trim() !== formatValue(field.param, field.param.value);
  }

  /** The buttons and the graph follow the value in the box. */
  function refresh(field: Field) {
    field.actions.hidden = !(field.typed && isPending(field));
    field.confirm.disabled = !connected || !checkValue(field.param, field.input.value).ok;
    if (watched?.name === field.param.name) showHistory();
  }

  /** The value that is chosen but not sent, when it is one the server takes. */
  function chosenValue(field: Field): number | null {
    const check = checkValue(field.param, field.input.value);
    return isPending(field) && check.ok ? check.value : null;
  }

  /** The graph of the watched parameter; nothing for one that was never changed. */
  function showHistory() {
    const field = watched && fields.get(watched.name);
    if (!watched || !field) return popup.hide();
    const changes = history.of(watched.name);
    const chosen = chosenValue(field);
    if (chosen === null && changes.length < 2) popup.hide();
    else popup.show(watched.holder, field.param, changes, chosen);
  }

  function watch(name: string, holder: HTMLElement) {
    const open = () => { watched = { name, holder }; showHistory(); };
    const close = () => { if (watched?.name === name) { watched = null; popup.hide(); } };
    holder.addEventListener('pointerenter', open);
    holder.addEventListener('pointerleave', close);
    holder.addEventListener('focusin', open);
    holder.addEventListener('focusout', () => { if (!holder.matches(':hover')) close(); });
  }

  /** The cross, or Esc: the box goes back to the value in force and nothing is sent. */
  function cancel(field: Field) {
    if (field.sending) return;
    showValue(field);
    setNote(field, '', '');
    refresh(field);
  }

  async function submit(field: Field) {
    if (field.sending) {
      field.again = true;
      return;
    }
    const { param, input } = field;
    if (!isPending(field)) return setNote(field, '', '');
    const check = checkValue(param, input.value);
    if (!check.ok) return setNote(field, check.error, 'error');
    if (!connected) return;
    const sent = input.value;
    field.sending = true;
    const result = await connection.command({ name: 'param_set', args: { name: param.name, value: toServer(param.name, check.value) } });
    field.sending = false;
    const { again } = field;
    field.again = false;
    if (result.ok) {
      field.param = { ...field.param, value: check.value };
      history.record(param.name, check.value);
    }
    // The box stays open while a value is on its way: the arrow keys give one after the other.
    if (again && input.value !== sent) return submit(field);
    if (input.value === sent) {
      showValue(field);
      setNote(field, result.ok ? '' : serverError(result.error), result.ok ? '' : 'error');
    }
    refresh(field);
  }

  function makeInput(param: Parameter, label: string): Field {
    const input = document.createElement('input');
    input.type = 'number';
    input.inputMode = param.integer ? 'numeric' : 'decimal';
    input.min = String(param.min);
    input.max = String(param.max);
    input.step = String(stepOf(param));
    input.name = param.name;
    input.id = `param-${param.name}`;
    input.setAttribute('aria-label', label);
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = input.min;
    slider.max = input.max;
    // Free, and rounded by `snapToSlider`: with a step the thumb could not reach the end of every range.
    slider.step = param.integer && param.max - param.min <= 100 ? '1' : 'any';
    slider.className = 'param-slider';
    slider.setAttribute('aria-label', `${label}, kaydırıcı`);
    input.disabled = slider.disabled = !connected;
    const note = document.createElement('small');
    note.className = 'param-note';
    note.setAttribute('role', 'status');
    const actions = document.createElement('span');
    actions.className = 'param-actions';
    actions.hidden = true;
    const confirm = actionButton('✓', 'Değişikliği onayla', 'param-confirm');
    const cancelButton = actionButton('✕', 'Değişikliği iptal et (eski değer kalır)', 'param-cancel');
    actions.append(confirm, cancelButton);
    const field: Field = { param, input, slider, note, actions, confirm, typed: false, sending: false, again: false };
    showValue(field);
    // The slider sends when the thumb is let go. A typed value waits for the tick (or Enter); the cross (or Esc) drops it.
    slider.addEventListener('change', () => void submit(field));
    confirm.addEventListener('click', () => void submit(field));
    cancelButton.addEventListener('click', () => cancel(field));
    for (const control of [input, slider]) control.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void submit(field);
      } else if (event.key === 'Escape') {
        cancel(field);
      }
    });
    const changed = () => {
      if (!isPending(field)) {
        setNote(field, '', '');
      } else {
        const check = checkValue(field.param, input.value);
        if (check.ok) setNote(field, '', '');
        else setNote(field, check.error, 'error');
      }
      refresh(field);
    };
    input.addEventListener('input', () => {
      field.typed = true;
      syncSlider(field);
      changed();
    });
    slider.addEventListener('input', () => {
      field.typed = false;
      const value = snapToSlider(field.param, Number(slider.value));
      input.value = formatValue(field.param, value);
      slider.style.setProperty('--fill', fillOf(value, field.param.min, field.param.max));
      changed();
    });
    fields.set(param.name, field);
    return field;
  }

  function fieldRow(param: Parameter): HTMLElement {
    const row = document.createElement('label');
    row.className = 'param-field';
    row.htmlFor = `param-${param.name}`; // the box, not the slider that comes first
    const text = document.createElement('span');
    const label = fieldLabel(param.name, param.label);
    text.textContent = label;
    const field = makeInput(param, label);
    const control = document.createElement('span');
    control.className = 'param-control';
    control.append(field.slider, field.input, field.actions);
    row.append(text, control, field.note);
    watch(param.name, row);
    return row;
  }

  function table(section: Section): HTMLElement {
    const { rows, columns, cells } = section.table!;
    const element = document.createElement('table');
    element.className = 'param-table';
    const head = element.createTHead().insertRow();
    head.append(document.createElement('th'));
    for (const column of columns) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = columnLabel(column);
      head.append(th);
    }
    const body = element.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = rowLabel(section.group, row);
      if (/^\d+$/.test(row) && (section.group === 'net' || section.group === 'players')) {
        const player = Number(row);
        th.textContent = names.get(player) ?? th.textContent;
        playerHeads.set(player, [...(playerHeads.get(player) ?? []), th]);
      }
      tr.append(th);
      for (const column of columns) {
        const td = tr.insertCell();
        const param = cells.get(cellKey(row, column));
        if (!param) continue;
        const field = makeInput(param, `${rowLabel(section.group, row)} · ${columnLabel(column)}`);
        const control = document.createElement('span');
        control.className = 'param-control';
        control.append(field.slider, field.input);
        td.append(control, field.actions, field.note);
        watch(param.name, td);
      }
    }
    // Wide tables (the network table has seven columns) scroll inside their group.
    const wrap = document.createElement('div');
    wrap.className = 'param-table-wrap';
    wrap.append(element);
    return wrap;
  }

  function build(list: readonly Parameter[]) {
    fields.clear();
    playerHeads.clear();
    watched = null;
    popup.hide();
    const shown = (options.include ? list.filter(options.include) : list).map(shownParam);
    for (const param of shown) history.record(param.name, param.value);
    const sections = layout(shown).map((section) => {
      const details = document.createElement('details');
      details.className = 'param-group';
      details.dataset.group = section.group;
      details.open = (options.open ?? ['game']).includes(section.group);
      const summary = document.createElement('summary');
      summary.textContent = groupLabel(section.group);
      details.append(summary, ...section.fields.map(fieldRow));
      if (section.table) details.append(table(section));
      return details;
    });
    // Keep the groups the admin opened when the list comes again (reconnect, param_reset).
    const open = new Set(Array.from(root.querySelectorAll<HTMLDetailsElement>('details[open]'), (d) => d.dataset.group));
    if (open.size > 0) for (const d of sections) d.open = open.has(d.dataset.group);
    root.replaceChildren(...sections);
    if (query) applyFilter();
  }

  /**
   * Hides fields and table rows that do not match; opens the groups that have a match.
   * A table cell is only emptied (not removed), so the other cells stay under their column.
   */
  function applyFilter(): number {
    const words = foldText(query).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const field of fields.values()) {
      const text = foldText(`${field.param.name} ${field.param.label ?? ''} ${field.input.getAttribute('aria-label') ?? ''}`);
      const match = words.every((w) => text.includes(w));
      const holder = field.input.closest<HTMLElement>('.param-field, td')!;
      if (holder.tagName === 'TD') holder.toggleAttribute('data-filtered', !match);
      else holder.hidden = !match;
      if (match) shown++;
    }
    const visible = (e: HTMLElement) => !e.hidden && !e.hasAttribute('data-filtered') && e.childElementCount > 0;
    for (const row of root.querySelectorAll<HTMLTableRowElement>('.param-table tbody tr')) {
      row.hidden = ![...row.querySelectorAll<HTMLElement>('td')].some(visible);
    }
    for (const details of root.querySelectorAll<HTMLDetailsElement>('.param-group')) {
      const any = [...details.querySelectorAll<HTMLElement>('.param-field, td')].some(visible);
      details.hidden = !any;
      if (words.length > 0 && any) details.open = true;
    }
    return shown;
  }

  /** A value changed somewhere else: another admin command, `param_reset`, or the server itself. */
  function update(name: string, serverValue: number) {
    const value = toShown(name, serverValue);
    const field = fields.get(name);
    if (field) history.record(name, value);
    if (!field || field.sending) return;
    const editing = (document.activeElement === field.input || document.activeElement === field.slider) &&
      field.input.value.trim() !== formatValue(field.param, field.param.value);
    field.param = { ...field.param, value };
    if (editing) {
      setNote(field, `Başka yerden değişti: ${formatValue(field.param, value)}`, 'info');
    } else {
      showValue(field);
      if (field.note.dataset.kind !== 'error') setNote(field, '', '');
    }
    refresh(field);
  }

  // The window stands still on the screen: it would stay behind when the page moves.
  globalThis.addEventListener?.('scroll', popup.hide, { capture: true, passive: true });

  const unsubscribe = connection.subscribe((event) => {
    switch (event.t) {
      case 'connection':
        connected = event.status === 'connected';
        for (const field of fields.values()) {
          field.input.disabled = field.slider.disabled = !connected;
          refresh(field);
        }
        break;
      case 'snapshot':
        build(event.params);
        break;
      case 'params':
        build(event.list);
        break;
      case 'param':
        update(event.name, event.value);
        break;
    }
  });

  return {
    setPlayerNames(next: ReadonlyMap<number, string>) {
      names = next;
      for (const [player, heads] of playerHeads) {
        for (const th of heads) th.textContent = next.get(player) ?? `Oyuncu ${player + 1}`;
      }
    },
    filter(next: string) {
      query = next;
      return applyFilter();
    },
    dispose() {
      unsubscribe();
      globalThis.removeEventListener?.('scroll', popup.hide, { capture: true });
    },
  };
}

function foldText(text: string): string {
  return text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}
