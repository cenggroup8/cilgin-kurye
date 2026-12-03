import { type DemoOptions, type NetClient } from '../net/index.ts';

export function bindReplayOptions(menu: HTMLDetailsElement, client: NetClient, showNetwork: boolean) {
  const form = menu.querySelector('form')!;
  const fields = form.querySelector('fieldset')!;
  const status = form.querySelector<HTMLElement>('[role="status"]')!;
  const delay = form.querySelector<HTMLInputElement>('[name="delayMs"]')!;
  const loss = form.querySelector<HTMLInputElement>('[name="lossPercent"]')!;
  const obstacles = form.querySelector<HTMLInputElement>('[name="keepObstacles"]')!;
  const reset = form.querySelector<HTMLButtonElement>('#replay-reset-network')!;
  form.querySelector<HTMLElement>('.replay-network')!.hidden = !showNetwork;
  reset.hidden = !showNetwork;
  delay.disabled = loss.disabled = !showNetwork;
  let applied: DemoOptions | undefined;

  function send(options: DemoOptions) {
    status.textContent = client.demoOptions(options) ? 'Uygulanıyor…' : 'Bağlantı bekleniyor…';
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send({
      delayMs: showNetwork ? delay.valueAsNumber : 0,
      lossPercent: showNetwork ? loss.valueAsNumber : 0,
      keepObstacles: obstacles.checked,
    });
  });
  reset.addEventListener('click', () => {
    if (applied) send({ delayMs: 0, lossPercent: 0, keepObstacles: applied.keepObstacles });
  });

  client.subscribe((event) => {
    if (event.t === 'connection' && event.state !== 'connected') {
      fields.disabled = true;
      status.textContent = 'Bağlantı bekleniyor…';
    }
    if (event.t === 'welcome') client.demoOptions();
    if (event.t === 'demo_options') {
      applied = event.options;
      delay.max = String(Math.max(1000, applied.delayMs));
      delay.value = String(applied.delayMs);
      loss.value = String(applied.lossPercent);
      obstacles.checked = applied.keepObstacles;
      fields.disabled = false;
      status.textContent = showNetwork
        ? `Etkin · ${applied.delayMs} ms gecikme, %${applied.lossPercent} paket kaybı`
        : `Kalıcı engeller ${applied.keepObstacles ? 'açık' : 'kapalı'}.`;
    }
  });

  return (visible: boolean) => {
    menu.hidden = !visible;
    if (!visible) menu.open = false;
  };
}
