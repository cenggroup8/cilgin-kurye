const get = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('[role="tab"]')];
const title = get('scenario-title');
const examples = get('examples');
const error = get('error');
const previous = get('previous');
const next = get('next');
let activeTab = tabs[0];
let results = [];
let index = 0;

function openTab(selected) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    get(tab.getAttribute('aria-controls')).hidden = !active;
  }
  activeTab = selected;
}
for (const tab of tabs) {
  tab.addEventListener('click', () => openTab(tab));
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const selected = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs.find((other) => other !== tab);
    openTab(selected);
    selected.focus();
  });
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function showSlide() {
  const result = results[index];
  title.textContent = result.title;
  get('position').textContent = `${index + 1} / ${results.length}`;
  previous.disabled = index === 0;
  next.disabled = index === results.length - 1;
  error.textContent = result.error ? `Senaryo başarısız: ${result.error}` : '';
  error.hidden = !result.error;
  const cards = (result.examples ?? []).map(({ label, input, output }) => {
    const card = element('article', '');
    card.append(element('h3', label));
    for (const [heading, value] of [['Girdi', input], ['Çıktı', output]]) {
      const caption = element('p', heading);
      caption.className = 'value-label';
      card.append(caption, element('pre', JSON.stringify(value, null, 2)));
    }
    return card;
  });
  examples.replaceChildren(...cards);
}

function move(step) {
  const destination = index + step;
  if (destination < 0 || destination >= results.length) return;
  index = destination;
  showSlide();
}
previous.addEventListener('click', () => move(-1));
next.addEventListener('click', () => move(1));
document.addEventListener('keydown', (event) => {
  if (activeTab !== tabs[0] || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault();
    move(event.key === 'PageUp' ? -1 : 1);
  }
});

async function json(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

json('/demo/scenarios').then((data) => {
  results = data;
  showSlide();
}).catch(() => {
  title.textContent = 'Senaryolar yüklenemedi';
});

json('/demo/ride').then(({ phone, qr, code }) => {
  const address = get('phone-address');
  if (phone) {
    const link = element('a', phone);
    link.href = phone;
    address.append(link);
    get('qr').src = qr;
    get('qr').hidden = false;
  } else {
    address.textContent = 'Telefon adresi için bilgisayarı telefonla aynı Wi-Fi ağına bağlayıp demoyu yeniden başlatın.';
  }
  get('code').textContent = code;
  get('desktop').href = `/?code=${encodeURIComponent(code)}`;
}).catch(() => {
  get('phone-address').textContent = 'Sürüş bilgileri yüklenemedi.';
});
