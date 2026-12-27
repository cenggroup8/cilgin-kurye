// A small data table: search, sort by column, empty state. The rows are rebuilt only when
// the data or the view changed, so a page that gets metrics twice per second stays light.

export interface Column<Row> {
  key: string;
  label: string;
  /** Text in the cell; the value used for sorting comes from `sort` or this text. */
  text: (row: Row) => string;
  sort?: (row: Row) => number | string | undefined;
  numeric?: boolean;
  /** Extra content after the text, for example a sparkline. */
  extra?: (row: Row) => Node | undefined;
  /** Fixed width of the column (CSS length), so a search never moves the columns. */
  width?: string;
}

export interface TableView {
  query: string;
  sortKey: string;
  descending: boolean;
}

/** Rows whose text in any column contains every word of the query (case and Turkish İ/ı aware). */
export function filterRows<Row>(rows: readonly Row[], columns: readonly Column<Row>[], query: string): Row[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const text = fold(columns.map((c) => c.text(row)).join(' '));
    return words.every((w) => text.includes(w));
  });
}

/** Sorts by one column. Empty values always go last, whatever the direction. */
export function sortRows<Row>(rows: readonly Row[], column: Column<Row> | undefined, descending: boolean): Row[] {
  if (!column) return [...rows];
  const value = column.sort ?? column.text;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    const xEmpty = x === undefined || x === '' || x === '—';
    const yEmpty = y === undefined || y === '' || y === '—';
    if (xEmpty || yEmpty) return xEmpty === yEmpty ? 0 : xEmpty ? 1 : -1;
    const order = typeof x === 'number' && typeof y === 'number'
      ? x - y : String(x).localeCompare(String(y), 'tr', { numeric: true });
    return descending ? -order : order;
  });
}

function fold(text: string): string {
  return text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

export function createTable<Row>(options: {
  caption: string;
  columns: Column<Row>[];
  rowKey: (row: Row) => string;
  /** Text when there are no rows; a function, so it can say "still waiting" before the first data. */
  empty: string | (() => string);
  initialSort: string;
  /** Rows can be chosen with a click (or Enter); the chosen one is marked. */
  onSelect?: (row: Row) => void;
  isSelected?: (row: Row) => boolean;
}) {
  const { columns } = options;
  const view: TableView = { query: '', sortKey: options.initialSort, descending: false };
  let rows: readonly Row[] = [];

  const table = document.createElement('table');
  table.className = 'data-table';
  const caption = table.createCaption();
  caption.textContent = options.caption;
  caption.className = 'visually-hidden';
  // Header and cells share these widths; with `table-layout: fixed` they never change.
  const colgroup = document.createElement('colgroup');
  for (const column of columns) {
    const col = document.createElement('col');
    if (column.width) col.style.width = column.width;
    colgroup.append(col);
  }
  table.append(colgroup);
  // The table scrolls inside its own box on narrow screens, never the whole page.
  const scroll = document.createElement('div');
  scroll.className = 'table-scroll';
  scroll.append(table);
  const headRow = table.createTHead().insertRow();
  const sortButtons = new Map<string, HTMLButtonElement>();
  for (const column of columns) {
    const th = document.createElement('th');
    th.scope = 'col';
    if (column.numeric) th.classList.add('num');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sort';
    button.textContent = column.label;
    button.addEventListener('click', () => {
      view.descending = view.sortKey === column.key ? !view.descending : !!column.numeric;
      view.sortKey = column.key;
      render();
    });
    sortButtons.set(column.key, button);
    th.append(button);
    headRow.append(th);
  }
  const body = table.createTBody();
  const empty = document.createElement('p');
  empty.className = 'empty';

  const lines = new Map<string, { tr: HTMLTableRowElement; row: Row }>();

  function makeLine(key: string, row: Row) {
    const line = { tr: document.createElement('tr'), row };
    const { tr } = line;
    tr.dataset.key = key;
    if (options.onSelect) {
      const choose = options.onSelect;
      tr.classList.add('is-selectable');
      tr.tabIndex = 0;
      tr.addEventListener('click', () => choose(line.row));
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(line.row); } });
    }
    for (const column of columns) {
      const td = tr.insertCell();
      if (column.numeric) td.classList.add('num');
      td.append('');
    }
    return line;
  }

  function fillLine(tr: HTMLTableRowElement, row: Row) {
    if (options.onSelect) {
      const selected = options.isSelected?.(row) ?? false;
      tr.classList.toggle('is-selected', selected);
      tr.setAttribute('aria-selected', String(selected));
    }
    columns.forEach((column, i) => {
      const td = tr.cells[i]!;
      const text = column.text(row);
      const node = td.firstChild!;
      if (node.nodeValue !== text) node.nodeValue = text;
      // Cells cut with an ellipsis keep their full text as a tooltip.
      const title = text.length > 18 ? text : '';
      if (td.title !== title) td.title = title;
      const extra = column.extra?.(row);
      if (extra && td.childNodes[1]) td.childNodes[1].replaceWith(extra);
      else if (extra) td.append(extra);
      else td.childNodes[1]?.remove();
    });
  }

  function render() {
    for (const [key, button] of sortButtons) {
      const th = button.parentElement!;
      if (key === view.sortKey) th.setAttribute('aria-sort', view.descending ? 'descending' : 'ascending');
      else th.removeAttribute('aria-sort');
    }
    const shown = sortRows(filterRows(rows, columns, view.query), columns.find((c) => c.key === view.sortKey), view.descending);
    // A row stays the same element while its values change: a new one under the pointer would lose its hover (and focus).
    const keep = new Set(shown.map(options.rowKey));
    for (const [key, line] of lines) if (!keep.has(key)) { line.tr.remove(); lines.delete(key); }
    shown.forEach((row, i) => {
      const key = options.rowKey(row);
      let line = lines.get(key);
      if (!line) lines.set(key, line = makeLine(key, row));
      line.row = row;
      fillLine(line.tr, row);
      if (body.rows[i] !== line.tr) body.insertBefore(line.tr, body.rows[i] ?? null);
    });
    empty.hidden = shown.length > 0;
    empty.textContent = rows.length === 0
      ? (typeof options.empty === 'function' ? options.empty() : options.empty)
      : 'Aramaya uyan satır yok. Aramayı değiştirin ya da temizleyin.';
    scroll.hidden = shown.length === 0;
  }

  return {
    element: [scroll, empty] as const,
    view,
    setRows(next: readonly Row[]) {
      rows = next;
      render();
    },
    /** Draws the rows again (the chosen row changed). */
    refresh() {
      render();
    },
    setQuery(query: string) {
      view.query = query;
      render();
    },
  };
}
