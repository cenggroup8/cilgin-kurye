import type { AdminConnection } from '../comm/connection.ts';
import { serverError } from '../params/paramModel.ts';

const NAME = 'game.team_size';
const TEAMS = 4;

/**
 * "4 kişilik / 8 kişilik" in the lobby card: how many players the next game has. The value of a
 * button is the number of places in a team. They show the value of the server, not the click.
 */
export function bindTeamSize(connection: AdminConnection, box: HTMLElement) {
  const buttons = [...box.querySelectorAll<HTMLButtonElement>('button[data-places]')];
  const note = box.querySelector<HTMLElement>('[role="status"]')!;
  let connected = false;
  let value: number | undefined; // undefined: this server has no such parameter
  let busy = false;

  function show() {
    box.hidden = value === undefined;
    for (const b of buttons) {
      b.disabled = !connected || busy;
      b.setAttribute('aria-pressed', String(Number(b.dataset.places) === value));
    }
  }

  async function choose(places: number) {
    if (busy || places === value) return;
    busy = true;
    note.textContent = '';
    show();
    const result = await connection.command({ name: 'param_set', args: { name: NAME, value: places } });
    busy = false;
    if (result.ok) value = places;
    else note.textContent = result.error === 'team_too_big'
      ? `Bir takımda ${places} kişiden fazlası var. ${places * TEAMS} kişilik oyun için önce takımlar dağılmalı.`
      : serverError(result.error);
    show();
  }

  for (const b of buttons) b.addEventListener('click', () => void choose(Number(b.dataset.places)));
  show();
  return connection.subscribe((event) => {
    if (event.t === 'connection') connected = event.status === 'connected';
    else if (event.t === 'snapshot') value = event.params.find((p) => p.name === NAME)?.value;
    else if (event.t === 'params') value = event.list.find((p) => p.name === NAME)?.value;
    else if (event.t === 'param' && event.name === NAME) {
      value = event.value;
      note.textContent = '';
    } else return;
    show();
  });
}
