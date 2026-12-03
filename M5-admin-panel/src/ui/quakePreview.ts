import type { AdminConnection } from '../comm/connection.ts';
import type { BoardData } from '../comm/protocol.ts';
import { formatNumber } from './format.ts';

export interface QuakeCue {
  zone: number;
  label: string;
}

const DISPLAY_MS = 5_000;
const DIRECTIONS = ['KB', 'K', 'KD', 'B', 'M', 'D', 'GB', 'G', 'GD'];

export function bindQuakePreview(connection: AdminConnection, renderMap: (cue: QuakeCue | null) => void) {
  const preview = document.querySelector<HTMLElement>('#quake-preview')!;
  const status = preview.querySelector<HTMLElement>('[role="status"]')!;
  const grid = preview.querySelector<HTMLElement>('.quake-preview-grid')!;
  const select = document.querySelector<HTMLSelectElement>('#quake select[name="zone"]')!;
  const names = new Map(Array.from(select.options, (option) => [Number(option.value), option.text]));
  const cells = DIRECTIONS.map((direction, zone) => {
    const cell = document.createElement('span');
    cell.textContent = direction;
    cell.title = names.get(zone) ?? direction;
    grid.append(cell);
    return cell;
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let previous: BoardData['quake'];
  let lastSample = -Infinity;

  function clear(): void {
    clearTimeout(timeout);
    timeout = undefined;
    preview.hidden = true;
    renderMap(null);
  }

  function show({ mag, zone }: { mag: number; zone: number }): void {
    const name = names.get(zone);
    if (!name) return;
    clearTimeout(timeout);
    const label = `${name} · Büyüklük ${formatNumber(mag)}`;
    status.textContent = label;
    cells.forEach((cell, index) => cell.toggleAttribute('data-active', zone === -1 || zone === index));
    preview.hidden = false;
    renderMap({ zone, label });
    timeout = setTimeout(clear, DISPLAY_MS);
  }

  connection.subscribe((event) => {
    if (event.t === 'connection' && event.status !== 'connected') {
      if (timeout !== undefined) clear();
      previous = undefined;
      lastSample = -Infinity;
    }
    if (event.t !== 'snapshot' && event.t !== 'board') return;
    const { quake, samples } = event.board;
    const sample = samples.reduce((latest, entry) =>
      entry.name === 'quake.mag' ? Math.max(latest, entry.time) : latest, -Infinity);
    if (quake && (quake.zone !== previous?.zone || quake.mag !== previous?.mag || sample > lastSample)) show(quake);
    lastSample = Math.max(lastSample, sample);
    previous = quake;
  });

  return show;
}
