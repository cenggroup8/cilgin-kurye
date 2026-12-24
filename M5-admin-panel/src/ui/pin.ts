// The PIN of the admin page. The link in the server's terminal brings it after the "#", so it
// never goes into a request; the page keeps it for this tab and asks for it only when it is
// missing or wrong (for example after the server started again).

const KEY = 'ck-admin-pin';

type Place = Pick<Location, 'hash' | 'pathname' | 'search'>;

/** Takes the PIN out of `#pin=…` (and out of the address bar), or gives the one of this tab. */
export function takePin(
  place: Place = location,
  store: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
  clean: (url: string) => void = (url) => history.replaceState(null, '', url),
): string | undefined {
  const given = /^#pin=/.test(place.hash) ? new URLSearchParams(place.hash.slice(1)).get('pin') : null;
  if (given) {
    store.setItem(KEY, given);
    clean(place.pathname + place.search);
  }
  return store.getItem(KEY) ?? undefined;
}

/** Asks for the PIN. Nothing works without it, so the dialog cannot be closed without an answer. */
export function askPin(wrong: boolean): Promise<string> {
  const dialog = document.createElement('dialog');
  dialog.className = 'confirm';
  const title = document.createElement('h2');
  title.id = 'pin-title';
  title.textContent = 'Yönetim PIN\'i';
  const text = document.createElement('p');
  text.id = 'pin-text';
  text.textContent = wrong
    ? 'PIN yanlış ya da sunucu yeniden açıldı. Sunucunun terminalindeki PIN\'i yaz.'
    : 'Sunucunun terminalinde görünen PIN\'i yaz.';
  const form = document.createElement('form');
  form.className = 'pin-form';
  const input = document.createElement('input');
  input.name = 'pin';
  input.required = true;
  input.autocomplete = 'off';
  input.autocapitalize = 'characters';
  input.spellcheck = false;
  input.setAttribute('aria-labelledby', title.id);
  input.setAttribute('aria-describedby', text.id);
  const ok = document.createElement('button');
  ok.textContent = 'Bağlan';
  form.append(input, ok);
  dialog.append(title, text, form);
  dialog.setAttribute('aria-labelledby', title.id);
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener('cancel', (event) => event.preventDefault());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const pin = input.value.trim();
      if (!pin) return;
      sessionStorage.setItem(KEY, pin);
      dialog.close();
      dialog.remove();
      resolve(pin);
    });
    dialog.showModal();
    input.focus();
  });
}
