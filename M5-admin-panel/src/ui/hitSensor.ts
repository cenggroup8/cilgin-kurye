import type { AdminConnection } from '../comm/connection.ts';
import { serverError } from '../params/paramModel.ts';

const NAME = 'board.hit_sensor';

/** The on/off buttons of the board's hit sensor. They show the value of the server, not the click. */
export function bindHitSensor(connection: AdminConnection, buttons: readonly HTMLButtonElement[], log: (message: string) => void) {
  let connected = false;
  let value: number | undefined; // undefined: this server has no such parameter
  let busy = false;

  function show() {
    for (const b of buttons) {
      b.disabled = !connected || busy || value === undefined;
      b.setAttribute('aria-pressed', String(value === 1));
      b.textContent = `Tahta sensörü: ${value === 1 ? 'açık' : 'kapalı'}`;
    }
  }

  async function toggle() {
    const next = value === 1 ? 0 : 1;
    busy = true;
    show();
    const result = await connection.command({ name: 'param_set', args: { name: NAME, value: next } });
    busy = false;
    if (result.ok) value = next;
    else log(`Tahta sensörü değiştirilemedi: ${serverError(result.error)}`);
    show();
  }

  for (const b of buttons) b.addEventListener('click', () => void toggle());
  show();
  return connection.subscribe((event) => {
    if (event.t === 'connection') connected = event.status === 'connected';
    else if (event.t === 'snapshot') value = event.params.find((p) => p.name === NAME)?.value;
    else if (event.t === 'params') value = event.list.find((p) => p.name === NAME)?.value;
    else if (event.t === 'param' && event.name === NAME) value = event.value;
    else return;
    show();
  });
}
