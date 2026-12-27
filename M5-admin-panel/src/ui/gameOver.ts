import { formatNumber } from './format.ts';
import { TEAMS, type AdminStore } from './store.ts';
import { teamBadge } from './teamBadge.ts';

// "Oyun bitti!" with the winner, on a plate in the colour of the winner (cream at a draw) that drops in from the top on every page. It
// lies over the page and moves nothing. It stays until it is closed or the game leaves the end.

export interface Result {
  /** One team, more than one at a draw, none when nobody has a point. */
  winners: number[];
  best: number;
}

/**
 * The teams with the most points, as M1 counts them (`Match.finish`). M1 leaves out the teams
 * without players; they have no points, so they can only be among the best when nobody scored.
 */
export function gameResult(scores: readonly (number | undefined)[]): Result {
  const best = Math.max(0, ...scores.map((s) => s ?? 0));
  return { best, winners: best > 0 ? scores.flatMap((s, team) => (s === best ? [team] : [])) : [] };
}

export function bindGameOver(store: AdminStore, doc: Document = document) {
  // The live region is there from the start: a screen reader reads only what is put into it later.
  const host = doc.createElement('div');
  host.className = 'game-over-host';
  host.setAttribute('role', 'status');
  doc.body.append(host);

  const el = (tag: string, className: string, text = '') => {
    const e = doc.createElement(tag);
    e.className = className;
    e.textContent = text;
    return e;
  };
  const plate = el('div', 'game-over');
  const result = el('span', 'game-over-result');
  const close = el('button', 'game-over-close', '×');
  close.setAttribute('type', 'button');
  close.setAttribute('aria-label', 'Oyun bitti yazısını kapat');
  plate.append(el('strong', 'game-over-title', 'Oyun bitti!'), result, close);

  let closed = false;
  let shown = false;
  let key = '';
  const hide = () => {
    if (shown) plate.remove();
    shown = false;
  };
  close.addEventListener('click', () => {
    closed = true;
    hide();
  });

  return store.subscribe(() => {
    if (store.state?.phase !== 'ended') {
      closed = false;
      hide();
      return;
    }
    if (closed) return;
    // The last points come up to half a second after the end, so the result follows the scores.
    const { winners, best } = gameResult(Array.from({ length: TEAMS }, (_, team) => store.value(`score.${team}`)));
    const now = `${winners.join()}/${best}`;
    if (now !== key) {
      key = now;
      plate.setAttribute('data-team', winners.length === 1 ? String(winners[0]) : '');
      if (winners.length === 0) result.replaceChildren(el('span', '', 'Kimse puan alamadı'));
      else {
        result.replaceChildren(el('span', '', winners.length > 1 ? 'Berabere:' : 'Kazanan:'),
          ...winners.map((team) => teamBadge(team, doc)), el('b', '', `${formatNumber(best)} puan`));
      }
    }
    if (!shown) host.append(plate);
    shown = true;
  });
}
