import { teamName } from './roster.ts';

/**
 * The wide logo of a team in place of its name. It is drawn by assets/branding/teams/teams.css,
 * which the phone uses too; the name stays as text for a screen reader.
 */
export function teamBadge(team: number, doc: Document = document): HTMLElement {
  const badge = doc.createElement('span');
  badge.className = 'team-wide';
  badge.setAttribute('data-team', String(team));
  badge.textContent = teamName(team);
  return badge;
}
