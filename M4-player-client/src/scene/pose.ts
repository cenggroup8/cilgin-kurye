/** The grounds of the logos (assets/branding/teams/colors.json). */
export const TEAM_COLORS = ["#195a62", "#06be69", "#5d3dbb", "#ffbc00"] as const;

/** A light and a dark colour for the two riders of a team; one of the two is the colour of the logo. */
export const PLAYER_TONES = [
  ["#3fc4d4", "#195a62"],
  ["#7af5b4", "#06be69"],
  ["#a88fff", "#5d3dbb"],
  ["#ffbc00", "#c07400"],
] as const;

export const TEAM_NAMES = ["Alelade", "Über Eats", "Götür", "Zigros Yemek"] as const;

export function playerColor(team: number, tone: number): string {
  return PLAYER_TONES[team]?.[tone === 1 ? 1 : 0] ?? "#d0d4dc";
}

export function teamColor(team: number): string {
  return TEAM_COLORS[team] ?? "#d0d4dc";
}

export function yawOf(headingDeg: number): number {
  return (-headingDeg * Math.PI) / 180;
}

export function forwardOf(headingDeg: number): { x: number; z: number } {
  const r = (headingDeg * Math.PI) / 180;
  return { x: Math.sin(r), z: -Math.cos(r) };
}

export function roadWidth(grid: { lanes_per_direction: number; lane_width_m: number }): number {
  return 2 * grid.lanes_per_direction * grid.lane_width_m;
}

export function smoothing(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}
