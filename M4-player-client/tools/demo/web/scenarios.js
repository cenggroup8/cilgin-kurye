import { el } from './ortak.js';

function format(value) {
  if (value === null) return '—';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}: ${format(item)}`).join(' · ');
  return String(value);
}

function fields(values) {
  return el('dl', {}, ...Object.entries(values).map(([key, value]) =>
    el('div', {}, el('dt', {}, key), el('dd', {}, format(value)))));
}

function renderExamples(examples) {
  return examples.map(({ label, input, output }) => {
    const headings = el('tr', {},
      el('th', { class: 'scenario-input-group', scope: 'col' }, 'Girdi'),
      el('th', { class: 'scenario-output-group', scope: 'col' }, 'Ölçülen çıktı'));
    const values = el('tr', {},
      el('td', { class: 'scenario-cell-input' }, fields(input)),
      el('td', { class: 'scenario-cell-output' }, fields(output)));
    return el('section', { class: 'scenario-measurement' },
      el('h3', {}, label),
      el('div', { class: 'scenario-table' },
        el('table', {}, el('thead', {}, headings), el('tbody', {}, values))));
  });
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
      measurements.replaceChildren(...renderExamples(data.examples));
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
