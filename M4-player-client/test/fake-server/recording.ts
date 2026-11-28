import type { Control } from '../../src/controls/controls.ts';
import { defaultBikeState } from '../../src/predict/stub-bike.ts';
import type { BikeState } from '../../src/predict/types.ts';
import { fromPredictorPose } from '../../src/screens/hud/compass-source.ts';

// The recording uses the phone game-state fields from M1-1 (#78).
export const ticksPerSecond = 30;
const recording = [
  { ticks: 90, phase: 'lobby', timeLeftSeconds: 18, scores: [0, 0, 0, 0] },
  { ticks: 90, phase: 'countdown', timeLeftSeconds: 18, scores: [0, 0, 0, 0] },
  { ticks: 120, phase: 'playing', timeLeftSeconds: 18, scores: [0, 0, 0, 0] },
  { ticks: 90, phase: 'playing', timeLeftSeconds: 14, scores: [10, 0, 0, 0],
    obstacles: [{ id: 1, type: 'road_work', segment: 1, lane: 0, pos: 0.5 }] },
  { ticks: 60, phase: 'playing', timeLeftSeconds: 11, scores: [10, 0, 0, 0], fallTicks: 60 },
  { ticks: 60, phase: 'paused', timeLeftSeconds: 9, scores: [10, 0, 0, 0] },
  { ticks: 90, phase: 'playing', timeLeftSeconds: 9, scores: [10, 5, 0, 0],
    fallTicks: 60, quake: { mag: 6 } },
  { ticks: 180, phase: 'playing', timeLeftSeconds: 6, scores: [15, 5, 0, 0] },
  { ticks: 150, phase: 'ended', timeLeftSeconds: 0, scores: [15, 5, 0, 0], winners: [0] },
] as const;

export const recordingTicks = recording.reduce((sum, scene) => sum + scene.ticks, 0);

export interface ReplayPlayer {
  id: number;
  name: string;
  team?: number;
  connected: boolean;
  control: Control;
  pose: BikeState;
  findMeReadyAt: number;
}

export function spawnReplayBike(id: number): BikeState {
  return { ...defaultBikeState(), x: 50 + 4 * id, z: 7, angle: Math.PI / 2 };
}

export function replayFrame(replayTick: number) {
  let elapsed = Math.min(replayTick, recordingTicks - 1);
  let obstacleVersion = 0;
  for (const state of recording) {
    if (elapsed < state.ticks) {
      const fallTicksLeft = 'fallTicks' in state ? Math.max(0, state.fallTicks - elapsed) : 0;
      return { state, elapsed, obstacleVersion, fallTicksLeft };
    }
    if ('obstacles' in state) obstacleVersion += 2;
    elapsed -= state.ticks;
  }
  throw new RangeError('Invalid recording tick');
}

export function recordedState(tick: number, replayTick: number, players: readonly ReplayPlayer[]) {
  const { state, elapsed, obstacleVersion, fallTicksLeft } = replayFrame(replayTick);
  const { ticks } = state;
  const remainingSeconds = state.phase === 'playing'
    ? state.timeLeftSeconds - elapsed / ticksPerSecond : state.timeLeftSeconds;
  const gameTimeSeconds = 18 - remainingSeconds;
  const fallen = fallTicksLeft > 0;
  const hasPackage = gameTimeSeconds >= 4 && state.phase !== 'ended';
  const obstacles = 'obstacles' in state ? state.obstacles.map((obstacle) => ({
    ...obstacle, source: 'random' as const, endTick: tick + ticks - elapsed,
  })) : [];
  return {
    tick,
    phase: state.phase,
    gameTimeSeconds,
    remainingSeconds,
    players: players.flatMap(({ id, name, team, connected, control, pose, findMeReadyAt }) => team === undefined ? [] : [{
      index: id, name, team, connected, isBot: false,
      pose: { x: pose.x, z: pose.z, heading: fromPredictorPose(pose).headingDeg, speed: pose.speed,
        lean: Math.abs(pose.speed) > 0.1 ? control.steer * 0.55 : 0, sliding: false, fallen },
      control: { player: id, ...control },
      delivery: { hasPackage, targetPoint: hasPackage ? 2 : -1, targetPoints: 10,
        compassTarget: { x: hasPackage ? 150 : 18, z: 7 },
        findMeCooldown: Math.max(0, findMeReadyAt - tick) },
      penaltySeconds: fallTicksLeft / ticksPerSecond,
    }]),
    scores: state.scores.map((score, team) => ({ team, score })),
    obstacles,
    obstacleVersion: obstacleVersion + Number(obstacles.length > 0),
    quake: 'quake' in state ? {
      active: true, centerX: 120, centerZ: 7, radius: 500, magnitude: state.quake.mag,
      startTick: tick - elapsed, endTick: tick + ticks - elapsed,
    } : null,
    npcCars: [{ id: 0, x: 50 + gameTimeSeconds * 4, z: 3.5, heading: 90, speed: 4, lane: 1, size: 5 }],
    countdownTicksLeft: state.phase === 'countdown' ? ticks - elapsed : undefined,
    winners: 'winners' in state ? state.winners : undefined,
  };
}
