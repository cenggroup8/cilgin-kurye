import { teamName } from './roster.ts';

// The logo of a team and its name in the letters of that logo. Both are drawn by
// assets/branding/teams/teams.css, which the phone uses too.

export function teamLogo(team: number, doc: Document = document): HTMLElement {
  const logo = doc.createElement('span');
  logo.className = 'team-logo';
  logo.setAttribute('data-team', String(team));
  logo.setAttribute('aria-hidden', 'true');
  return logo;
}

export function teamWord(team: number, doc: Document = document): HTMLElement {
  const word = doc.createElement('span');
  word.className = 'team-word';
  word.setAttribute('data-team', String(team));
  word.textContent = teamName(team);
  return word;
}
