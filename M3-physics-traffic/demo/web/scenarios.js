import { el } from './ortak.js';

function renderTable({ headers, rows, inputColumns }) {
  const outputColumns = headers.length - inputColumns;
  const type = (i) => i < inputColumns ? 'input' : 'output';
  const group = (kind, colspan, text) =>
    el('th', { class: `scenario-${kind}-group`, scope: 'colgroup', colspan }, text);
  const columnGroup = (span) => el('colgroup', { span });
  return el('div', { class: 'scenario-table' },
    el('table', {},
      inputColumns ? columnGroup(inputColumns) : null,
      columnGroup(outputColumns),
      el('thead', {},
        el('tr', {},
          inputColumns ? group('input', inputColumns, 'Girdi') : null,
          group('output', outputColumns, 'Ölçülen çıktı')),
        el('tr', {}, ...headers.map((label, i) =>
          el('th', { class: `scenario-cell-${type(i)}`, scope: 'col' }, label)))),
      el('tbody', {}, ...rows.map((cells) => el('tr', {}, ...cells.map((cell, i) =>
        el('td', { class: `scenario-cell-${type(i)}` },
          typeof cell === 'string' ? cell : el('meter', {
            'aria-hidden': 'true', min: '0', max: String(cell.maximum || 1), value: String(cell.value),
          }))))))));
}

function renderBlocks(blocks) {
  const content = document.createDocumentFragment();
  let panel = content;
  for (const block of blocks) {
    if (block.kind === 'section') {
      panel = el('section', { class: 'scenario-measurement' },
        el('h3', {}, block.label),
        el('p', { class: 'scenario-input' }, el('strong', {}, 'Test koşulu'), block.inputs));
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
  const functions = el('div', { class: 'scenario-functions', 'aria-label': 'Çalışan fonksiyonlar' });
  const result = el('p', { class: 'scenario-result', role: 'status' });
  const measurements = el('div', { class: 'scenario-measurements', 'aria-label': 'Ölçülen çıktılar' });
  const previous = el('button', { type: 'button', onclick: () => move(-1) }, '← Önceki');
  const next = el('button', { type: 'button', class: 'scenario-next', onclick: () => move(1) }, 'Sonraki →');
  const spinner = el('span', { class: 'scenario-spinner', 'aria-hidden': 'true', hidden: '' });
  const rerun = el('button', {
    type: 'button', class: 'scenario-rerun', onclick: () => void show(index, true),
  }, spinner, 'Yeniden çalıştır');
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
        heading, result, functions),
      el('div', { class: 'scenario-toolbar' }, previous, next, rerun),
      measurements));

  async function show(position, repeat = false) {
    currentRequest?.abort();
    const request = new AbortController();
    currentRequest = request;
    index = position;
    const scenario = scenarios[index];
    heading.textContent = scenario.title;
    label.textContent = scenario.code;
    functions.replaceChildren(...scenario.functions.map((name) => el('code', {}, name)));
    progress.textContent = `${index + 1} / ${scenarios.length}`;
    previous.disabled = index === 0;
    next.disabled = index === scenarios.length - 1;
    rerun.disabled = true;
    spinner.hidden = false;
    buttons.forEach((button, i) => {
      if (i === index) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    result.dataset.state = 'loading';
    result.textContent = 'Senaryo çalışıyor…';
    if (!repeat) measurements.replaceChildren();
    measurements.setAttribute('aria-busy', 'true');

    // Let a manual rerun show visible feedback even when the local simulation is fast.
    const minimumFeedback = repeat ? new Promise((resolve) => setTimeout(resolve, 340)) : Promise.resolve();
    try {
      const response = await fetch(`/scenarios/${encodeURIComponent(scenario.name)}`, { signal: request.signal });
      if (!response.ok) throw new Error('Sonuç alınamadı.');
      const [data] = await Promise.all([response.json(), minimumFeedback]);
      if (request.signal.aborted) return;
      measurements.replaceChildren(renderBlocks(data.blocks));
      result.dataset.state = data.ok ? 'passed' : 'failed';
      result.textContent = data.ok ? data.takeaway : `Başarısız · ${data.message}`;
    } catch {
      await minimumFeedback;
      if (request.signal.aborted) return;
      result.dataset.state = 'failed';
      result.textContent = 'Senaryo yüklenemedi. Yeniden çalıştırmayı deneyin.';
    } finally {
      if (!request.signal.aborted) {
        rerun.disabled = false;
        spinner.hidden = true;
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
