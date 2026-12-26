import type { AdminConnection } from '../comm/connection.ts';
import { serverError } from '../params/paramModel.ts';
import { TEAM_NAMES } from './format.ts';
import { people, roster } from './roster.ts';

const NAME = 'game.team_size';
const TEAMS = 4;

/** Why a game with `places` in a team is not possible now, or null when it is. */
export function tooBig(teams: readonly number[], places: number): string | null {
  const size = places * TEAMS;
  const over = teams.length - size;
  if (over > 0) return `${teams.length} oyuncu var. ${size} kişilik oyun için ${over} kişi çıkmalı.`;
  const full = TEAM_NAMES.findIndex((_, t) => teams.filter((x) => x === t).length > places);
  return full < 0 ? null : `${TEAM_NAMES[full]} takımında ${places} kişiden fazlası var. Biri boş bir takıma geçmeli.`;
}

/**
 * "4 kişilik / 8 kişilik" in the lobby card: how many players the next game has. The value of a
 * button is the number of places in a team. They show the value of the server, not the click.
 */
export function bindTeamSize(connection: AdminConnection, box: HTMLElement) {
  let teams: number[] = []; // the team of every connected person
  let refused = 0; // the size that the note is about, 0 = no such note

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
    refused = 0;
    if (result.ok) value = places;
    else if (result.error === 'team_too_big') {
      refused = places;
      note.textContent = tooBig(teams, places) ?? serverError(result.error);
    } else note.textContent = serverError(result.error);
    show();
  }

  for (const b of buttons) b.addEventListener('click', () => void choose(Number(b.dataset.places)));
  show();
  return connection.subscribe((event) => {
    if (event.t === 'snapshot' || event.t === 'state') {
      teams = people(roster(event.state)).filter((p) => p.connected).map((p) => p.team);
      // The note follows the people: it goes away when the smaller game is possible.
      if (refused > 0) note.textContent = tooBig(teams, refused) ?? '';
    }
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
