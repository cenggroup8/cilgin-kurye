import { el } from './ortak.js';

function renderTable({ headers, rows }) {
  const row = (cells, makeCell) => el('tr', {}, ...cells.map(makeCell));
  return el('div', { class: 'scenario-table' },
    el('table', {},
      el('thead', {}, row(headers, (label) => el('th', { scope: 'col' }, label))),
      el('tbody', {}, ...rows.map((cells) => row(cells, (cell) => el('td', {},
        typeof cell === 'string' ? cell : el('meter', {
          'aria-hidden': 'true', min: '0', max: String(cell.maximum || 1), value: String(cell.value),
        })))))));
}

function renderBlocks(blocks) {
  const content = document.createDocumentFragment();
  let panel = content;
  for (const block of blocks) {
    if (block.kind === 'section') {
      panel = el('section', { class: 'scenario-measurement' },
        el('h3', {}, block.label),
        el('p', { class: 'scenario-input' }, el('strong', {}, 'Girdi'), block.inputs));
      content.append(panel);
    } else if (block.kind === 'table') {
      panel.append(renderTable(block));
    } else if (block.kind === 'note') {
      panel.append(el('p', { class: 'scenario-note' }, block.text));
    }
  }
  return content;
}

export function scenarioDeck(scenarios) {
  let index = 0;
  let currentRequest;
  const label = el('span', { class: 'scenario-code' });
  const heading = el('h2');
  const progress = el('span', { class: 'scenario-progress', 'aria-label': 'Senaryo sırası' });
  const result = el('p', { class: 'scenario-result', role: 'status' });
  const measurements = el('div', { class: 'scenario-measurements', 'aria-label': 'Ölçülen çıktılar' });
  const previous = el('button', { type: 'button', onclick: () => move(-1) }, '← Önceki');
  const next = el('button', { type: 'button', class: 'scenario-next', onclick: () => move(1) }, 'Sonraki →');
  const rerun = el('button', { type: 'button', class: 'scenario-rerun', onclick: () => void show(index) }, 'Yeniden çalıştır');
  const buttons = scenarios.map((scenario, position) =>
    el('button', { type: 'button', onclick: () => go(position) },
      el('span', { class: 'scenario-code' }, scenario.code), el('span', {}, scenario.title)));
  const element = el('section', { class: 'scenario-deck', 'aria-label': 'Demo Senaryoları' },
    el('aside', { class: 'scenario-index' },
      el('h2', {}, 'Demo Senaryoları'),
      el('ol', {}, ...buttons.map((button) => el('li', {}, button)))),
    el('article', { class: 'scenario-slide' },
      el('div', { class: 'scenario-hero' },
        el('div', { class: 'scenario-topline' }, label, progress),
        heading, result),
      el('div', { class: 'scenario-toolbar' }, previous, next, rerun),
      measurements));

  async function show(position) {
    currentRequest?.abort();
    const request = new AbortController();
    currentRequest = request;
    index = position;
    const scenario = scenarios[index];
    heading.textContent = scenario.title;
    label.textContent = scenario.code;
    progress.textContent = `${index + 1} / ${scenarios.length}`;
    previous.disabled = index === 0;
    next.disabled = index === scenarios.length - 1;
    rerun.disabled = true;
    buttons.forEach((button, i) => {
      if (i === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    result.dataset.state = 'loading';
    result.textContent = 'Senaryo çalışıyor…';
    measurements.replaceChildren();
    measurements.setAttribute('aria-busy', 'true');

    try {
      const response = await fetch(`/scenarios/${encodeURIComponent(scenario.name)}`, { signal: request.signal });
      if (!response.ok) throw new Error('Sonuç alınamadı.');
      const data = await response.json();
      if (request.signal.aborted) return;
      measurements.replaceChildren(renderBlocks(data.blocks));
      result.dataset.state = data.ok ? 'passed' : 'failed';
      result.textContent = data.ok ? data.takeaway : `Başarısız · ${data.message}`;
    } catch (error) {
      if (request.signal.aborted) return;
      result.dataset.state = 'failed';
      result.textContent = 'Senaryo yüklenemedi. Yeniden çalıştırmayı deneyin.';
    } finally {
      if (!request.signal.aborted) {
        rerun.disabled = false;
        measurements.removeAttribute('aria-busy');
      }
    }
  }

  function go(position) {
    if (position < 0 || position >= scenarios.length || position === index) return;
    void show(position);
    window.scrollTo(0, 0);
  }
  function move(delta) {
    go(index + delta);
  }
  return {
    element,
    open() {
      if (!currentRequest) void show(0);
    },
    keydown(event) {
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        move(1);
      }
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        move(-1);
      }
    },
  };
}
