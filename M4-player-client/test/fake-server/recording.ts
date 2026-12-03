import type { Control } from '../../src/controls/controls.ts';
import type { BikePose } from '../../src/predict/bike-predictor.ts';

export const ticksPerSecond = 30;
export const GAME_SECONDS = 45;
const countdownTicks = 3 * ticksPerSecond;
const rideTicks = GAME_SECONDS * ticksPerSecond;
const quakeAt = 30 * ticksPerSecond;
const quakeTicks = 2 * ticksPerSecond;

const pickup = { x: 18, z: 18 };
const drop = { x: 76, z: 9 };
export const spawnPose: BikePose = {
  x: 20, z: 1.75, heading: 90, speed: 0, lean: 0, sliding: false, fallen: false,
};

export const fixedObstacles = [
  { id: 0, type: 'puddle', segment: 0, lane: 1, pos: 0.32 },
  { id: 1, type: 'heavy_traffic', segment: 0, lane: 2, pos: 0.5 },
  { id: 2, type: 'accident', segment: 0, lane: 2, pos: 0.73 },
  { id: 3, type: 'road_work', segment: 0, lane: 0, pos: 0.88 },
] as const;
export const parkedCars = [44, 49, 54].map((x, id) => ({
  id, x, z: 5.25, heading: 90, speed: 0, lane: 2, size: 3.5,
}));

export interface ReplayPlayer {
  name: string;
  team?: number;
  control: Control;
  pose: BikePose;
  penaltyTicks: number;
  findMeReadyAt: number;
}

export function recordedState(tick: number, startedAt?: number, player?: ReplayPlayer) {
  const roundTick = startedAt === undefined ? 0 : tick - startedAt;
  const elapsed = Math.max(0, roundTick - countdownTicks);
  const phase = startedAt === undefined ? 'lobby'
    : roundTick < countdownTicks ? 'countdown' : elapsed < rideTicks ? 'playing' : 'ended';
  const hasPackage = elapsed >= 8 * ticksPerSecond && elapsed < 22 * ticksPerSecond;
  const score = elapsed >= 22 * ticksPerSecond ? 10 : 0;
  const team = player?.team;
  const remainingSeconds = Math.max(0, GAME_SECONDS - elapsed / ticksPerSecond);
  const quakeStart = tick - elapsed + quakeAt;
  return {
    tick,
    phase,
    gameTimeSeconds: GAME_SECONDS - remainingSeconds,
    remainingSeconds,
    players: player && team !== undefined ? [{
      index: 0, name: player.name, team, connected: true, isBot: false,
      pose: player.pose,
      control: { player: 0, ...player.control },
      delivery: {
        hasPackage, targetPoint: hasPackage ? team : -1, targetPoints: hasPackage ? 10 : 0,
        compassTarget: hasPackage ? drop : pickup,
        findMeCooldown: Math.max(0, player.findMeReadyAt - tick),
      },
      penaltySeconds: player.penaltyTicks / ticksPerSecond,
    }] : [],
    scores: [0, 1, 2, 3].map((id) => ({ team: id, score: id === team ? score : 0 })),
    obstacles: phase === 'playing' ? fixedObstacles : [],
    obstacleVersion: phase === 'playing' ? 1 : phase === 'ended' ? 2 : 0,
    npcCars: phase === 'playing' ? parkedCars : [],
    quake: phase === 'playing' && elapsed >= quakeAt && elapsed < quakeAt + quakeTicks ? {
      active: true, centerX: 120, centerZ: 7, radius: 500, magnitude: 6,
      startTick: quakeStart, endTick: quakeStart + quakeTicks,
    } : null,
    countdownTicksLeft: phase === 'countdown' ? countdownTicks - roundTick : undefined,
    winners: phase === 'ended' && team !== undefined ? [team] : undefined,
  };
}
