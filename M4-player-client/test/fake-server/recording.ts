import type { Control } from '../../src/controls/controls.ts';
import cityPlan from '../../../contracts/city_plan.json' with { type: 'json' };
import { defaultBikeState, leanOf } from '../../src/predict/stub-bike.ts';
import type { BikeState } from '../../src/predict/types.ts';
import { fromPredictorPose } from '../../src/screens/hud/compass-source.ts';

// The recording uses the phone game-state fields from M1-1 (#78).
export const ticksPerSecond = 30;
export const GAME_SECONDS = 150;
const recording = [
  { ticks: 90, phase: 'lobby', timeLeftSeconds: 150 },
  { ticks: 90, phase: 'countdown', timeLeftSeconds: 150 },
  { ticks: 750, phase: 'playing', timeLeftSeconds: 150, obstacles: true },
  { ticks: 750, phase: 'playing', timeLeftSeconds: 125 },
  { ticks: 900, phase: 'playing', timeLeftSeconds: 100 },
  { ticks: 60, phase: 'playing', timeLeftSeconds: 70, quake: { mag: 6 } },
  { ticks: 2040, phase: 'playing', timeLeftSeconds: 68 },
  { ticks: 150, phase: 'ended', timeLeftSeconds: 0 },
] as const;

export const recordingTicks = recording.reduce((sum, scene) => sum + scene.ticks, 0);
const deliveryPoints = 10;
const deliveryRadius = 4;
const stopSpeed = 0.5;

// Short practice routes share the real shops and keep the delivery pad near the same corner.
const routes = cityPlan.stores.map(({ pickup }) => {
  const east = pickup.x > cityPlan.world.size_m / 2;
  const south = pickup.z > cityPlan.world.size_m / 2;
  const direction = east ? -1 : 1;
  return {
    pickup,
    drop: { x: pickup.x + direction * 38, z: pickup.z + (south ? 9 : -9) },
    direction,
    segment: (south ? 25 : 0) + (east ? 4 : 0),
    lane: south ? 4 : 2,
  };
});
const obstacleTypes = ['puddle', 'heavy_traffic', 'accident', 'road_work'] as const;
const practiceObstacles = routes.flatMap(({ segment, lane, direction }, team) => obstacleTypes.map((type, i) => {
  const position = [0.62, 0.73, 0.85, 0.96][i];
  return { id: 4 * team + i, type, segment, lane: type === 'road_work' ? 0 : lane,
    pos: direction > 0 ? position : 1 - position, source: 'random' as const };
}));

export interface ReplayPlayer {
  id: number;
  name: string;
  team?: number;
  connected: boolean;
  control: Control;
  pose: BikeState;
  findMeReadyAt: number;
  hasPackage: boolean;
  score: number;
}

export function spawnReplayBike(id: number, team = 0): BikeState {
  const route = routes[team];
  return { ...defaultBikeState(), x: route.pickup.x - route.direction * (12 + id % 4),
    z: route.drop.z, angle: route.direction * Math.PI / 2 };
}

export function updateReplayDelivery(player: ReplayPlayer): void {
  if (player.team === undefined || !player.connected || player.pose.fallen || player.pose.paused) return;
  const { pickup, drop } = routes[player.team];
  const { x, z, speed } = player.pose;
  if (!player.hasPackage) {
    player.hasPackage = Math.hypot(x - pickup.x, z - pickup.z) <= pickup.radius_m;
  } else if (Math.hypot(x - drop.x, z - drop.z) <= deliveryRadius && Math.abs(speed) < stopSpeed) {
    player.hasPackage = false;
    player.score += deliveryPoints;
  }
}

export function replayFrame(replayTick: number) {
  let elapsed = Math.min(replayTick, recordingTicks - 1);
  let obstacleVersion = 0;
  for (const state of recording) {
    if (elapsed < state.ticks) {
      const fallTicksLeft = 'quake' in state ? state.ticks - elapsed : 0;
      return { state, elapsed, obstacleVersion, fallTicksLeft };
    }
    if ('obstacles' in state) obstacleVersion += 2;
    elapsed -= state.ticks;
  }
  throw new RangeError('Invalid recording tick');
}

export function recordedState(tick: number, replayTick: number, players: readonly ReplayPlayer[], keepObstacles = false) {
  const { state, elapsed, obstacleVersion, fallTicksLeft } = replayFrame(replayTick);
  const { ticks } = state;
  const remainingSeconds = state.phase === 'playing'
    ? state.timeLeftSeconds - elapsed / ticksPerSecond : state.timeLeftSeconds;
  const gameTimeSeconds = GAME_SECONDS - remainingSeconds;
  const fallen = fallTicksLeft > 0;
  const persistent = keepObstacles && state.phase === 'playing';
  const obstacles = persistent || 'obstacles' in state ? practiceObstacles.map((obstacle) => ({
    ...obstacle, endTick: persistent ? tick + Math.ceil(remainingSeconds * ticksPerSecond) : tick + ticks - elapsed,
  })) : [];
  const scores = routes.map((_, team) => ({
    team, score: players.reduce((sum, player) => sum + (player.team === team ? player.score : 0), 0),
  }));
  const winningScore = Math.max(...scores.map(({ score }) => score));
  const traffic = obstacles.filter(({ type }) => type === 'heavy_traffic').flatMap((obstacle) => {
    const { direction, drop } = routes[Math.floor(obstacle.id / 4)];
    return [0, 1, 2].map((i) => ({
      id: 1 + obstacle.id * 3 + i, x: drop.x + direction * (13 + i * 4),
      z: drop.z < 250 ? 5.25 : 494.75, heading: direction > 0 ? 90 : 270, speed: 0, lane: obstacle.lane, size: 3.5,
    }));
  });
  return {
    tick,
    phase: state.phase,
    gameTimeSeconds,
    remainingSeconds,
    players: players.flatMap(({ id, name, team, connected, control, pose, findMeReadyAt, hasPackage }) => team === undefined ? [] : [{
      index: id, name, team, connected, isBot: false,
      pose: { x: pose.x, z: pose.z, heading: fromPredictorPose(pose).headingDeg, speed: pose.speed,
        lean: leanOf(pose.speed, control.steer), sliding: false, fallen },
      control: { player: id, ...control },
      delivery: { hasPackage, targetPoint: hasPackage ? team : -1, targetPoints: hasPackage ? deliveryPoints : 0,
        compassTarget: hasPackage ? routes[team].drop : { x: routes[team].pickup.x, z: routes[team].pickup.z },
        findMeCooldown: Math.max(0, findMeReadyAt - tick) },
      penaltySeconds: fallTicksLeft / ticksPerSecond,
    }]),
    scores,
    obstacles,
    obstacleVersion: obstacleVersion + Number(obstacles.length > 0),
    quake: 'quake' in state ? {
      active: true, centerX: 120, centerZ: 7, radius: 500, magnitude: state.quake.mag,
      startTick: tick - elapsed, endTick: tick + ticks - elapsed,
    } : null,
    npcCars: [{ id: 0, x: (50 + gameTimeSeconds * 4) % cityPlan.world.size_m, z: 3.5, heading: 90,
      speed: 4, lane: 1, size: 5 }, ...traffic],
    countdownTicksLeft: state.phase === 'countdown' ? ticks - elapsed : undefined,
    winners: state.phase === 'ended' ? scores.filter(({ score }) => score === winningScore).map(({ team }) => team) : undefined,
  };
}
