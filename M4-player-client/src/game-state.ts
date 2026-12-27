import type { ObstacleType, SceneCar, SceneObstacle, SceneOrder, ScenePlayer, SceneQuake } from './scene/types.ts';
import { toHudFrame, type GameStateGuess, type PlayerGuess } from './screens/hud/hud-source.ts';
import { MAX_PLAYERS_PER_TEAM, type Phase, type TeamId } from './screens/placeholder-types.ts';

interface PhonePlayer extends PlayerGuess {
  name?: string;
  connected?: boolean;
  isBot?: boolean;
  tone?: number;
  pose?: Partial<Omit<ScenePlayer, 'id' | 'team' | 'tone'>>;
  control?: { seq?: number };
  delivery?: PlayerGuess['delivery'] & { compassTarget?: { x?: number; z?: number } | null; loadTicks?: number };
}

interface PhoneState extends GameStateGuess {
  phase?: string;
  countdownTicksLeft?: number;
  winners?: number[];
  queues?: readonly { team?: number; waiting?: number }[];
  players?: readonly PhonePlayer[];
  npcCars?: readonly { id?: number; x?: number; z?: number; heading?: number; speed?: number; size?: number; offroad?: boolean }[];
  obstacles?: readonly Partial<SceneObstacle>[];
  quake?: { active?: boolean; centerX?: number; centerZ?: number; radius?: number; magnitude?: number } | null;
  /** Physics values of the server (admin parameters) and the speed factor of each player. */
  physics?: Partial<Record<PhysicsField, number>> & { speedFactors?: readonly number[] };
  /** The admin turned the arrow to the target on (parameter `game.compass`). Missing = off. */
  compass?: boolean;
  /** Places in a team (parameter `game.team_size`). Missing = 2. */
  teamSize?: number;
}

/** The physics values the phone's prediction must share with the server. */
export interface FramePhysics {
  params: Partial<Record<PhysicsField, number>>;
  speedFactor: number;
}

type PhysicsField = 'topSpeed' | 'grip' | 'gripPuddle' | 'gripQuake' | 'fallSpeed' | 'accidentSpeed';
const PHYSICS_FIELDS: readonly PhysicsField[] = ['topSpeed', 'grip', 'gripPuddle', 'gripQuake', 'fallSpeed', 'accidentSpeed'];

function readPhysics(raw: PhoneState['physics'], self: number): FramePhysics | null {
  if (!raw || typeof raw !== 'object') return null;
  const params: Partial<Record<PhysicsField, number>> = {};
  for (const field of PHYSICS_FIELDS) if (numeric(raw[field]) && raw[field] > 0) params[field] = raw[field];
  const factor = Array.isArray(raw.speedFactors) ? raw.speedFactors[self] : undefined;
  return { params, speedFactor: numeric(factor) && factor > 0 ? factor : 1 };
}

/**
 * The server always sends 8 places. A place that nobody has, person or bot, is a bot without a
 * name; its pose is (0, 0), next to the blue store, so it must not be drawn or counted.
 */
function isEmptyPlace(p: PhonePlayer | null | undefined): boolean {
  return p?.isBot === true && p.name === '';
}

function numeric(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function items<T>(value: readonly T[] | undefined): readonly T[] {
  return Array.isArray(value) ? value : [];
}

export function teamId(value: unknown): TeamId | null {
  return value === 0 || value === 1 || value === 2 || value === 3 ? value : null;
}

const phases: ReadonlySet<string> = new Set(['lobby', 'countdown', 'playing', 'paused', 'ended']);
const obstacleTypes: ReadonlySet<ObstacleType> = new Set(['heavy_traffic', 'road_work', 'accident', 'puddle']);

/**
 * The winning teams at the end of a game. The server does not send `winners` to the phones yet, so
 * without it the rule of M1 (`Match.finish`) is used here: of the teams that play, those with the
 * most points; more than one is a draw.
 */
function winnersOf(state: PhoneState, scores: readonly number[]): number[] {
  if (Array.isArray(state.winners)) return state.winners.filter(numeric);
  if (state.phase !== 'ended') return [];
  const teams = [...new Set(items(state.players).filter((p) => !isEmptyPlace(p)).map((p) => teamId(p?.team)))]
    .filter((team) => team !== null).sort((a, b) => a - b);
  const best = Math.max(...teams.map((team) => scores[team] ?? 0));
  return teams.filter((team) => (scores[team] ?? 0) === best);
}

export function readGameState(raw: Record<string, unknown>, self: number, assignedTeam: TeamId | null) {
  const state = raw as PhoneState;
  if (typeof state.phase !== 'string' || !phases.has(state.phase)) return null;
  const teamCounts = [0, 0, 0, 0];
  const players: ScenePlayer[] = [];
  let lastControl = 0;
  let target: { x: number; z: number } | null = null;
  const orders: SceneOrder[] = [];
  for (const p of items(state.players)) {
    const team = teamId(p?.team);
    if (team === null || !numeric(p?.index) || isEmptyPlace(p)) continue;
    // A player that is away does not count: the server gives that place to the next one who asks.
    if (p.connected !== false && !p.isBot) teamCounts[team]!++;
    const tone = numeric(p.tone) ? p.tone : p.index % 2;
    const point = p.delivery?.compassTarget;
    const goal = numeric(point?.x) && numeric(point?.z) ? { x: point.x, z: point.z } : null;
    if (p.index === self) {
      lastControl = numeric(p.control?.seq) ? p.control.seq : 0;
      target = goal;
    }
    const hasPackage = p.delivery?.hasPackage === true;
    const load = p.delivery?.loadTicks;
    orders.push({ id: p.index, team, hasPackage, target: hasPackage ? goal : null, loadTicks: numeric(load) && load > 0 ? load : 0 });
    const pose = p.pose;
    if (!numeric(pose?.x) || !numeric(pose.z) || !numeric(pose.heading)) continue;
    players.push({
      id: p.index, team, tone, x: pose.x, z: pose.z, heading: pose.heading,
      lean: numeric(pose.lean) ? pose.lean : 0, speed: numeric(pose.speed) ? pose.speed : 0,
      ...(numeric(pose.slip) ? { slip: pose.slip } : {}),
      fallen: pose.fallen === true, sliding: pose.sliding === true,
    });
  }
  const cars: SceneCar[] = [];
  for (const car of items(state.npcCars)) {
    if (!numeric(car?.id) || !numeric(car.x) || !numeric(car.z) || !numeric(car.heading)) continue;
    cars.push({
      id: car.id, x: car.x, z: car.z, heading: car.heading,
      length: numeric(car.size) ? car.size : 4.5, width: 2, offroad: car.offroad === true,
      ...(numeric(car.speed) ? { speed: car.speed } : {}),
    });
  }
  const obstacles: SceneObstacle[] = [];
  for (const o of items(state.obstacles)) {
    if (numeric(o?.id) && o.type && obstacleTypes.has(o.type) && numeric(o.segment) && numeric(o.lane) && numeric(o.pos)) {
      obstacles.push({ id: o.id, type: o.type, segment: o.segment, lane: o.lane, pos: o.pos, ...(numeric(o.length) && o.length > 0 ? { length: o.length } : {}) });
    }
  }
  const waiting = [0, 0, 0, 0];
  for (const queue of items(state.queues)) {
    const team = teamId(queue?.team);
    if (team !== null && numeric(queue.waiting)) waiting[team] = queue.waiting;
  }
  const q = state.quake;
  const quake: SceneQuake | null = q?.active && numeric(q.centerX) && numeric(q.centerZ) &&
    numeric(q.radius) && numeric(q.magnitude)
    ? { x: q.centerX, z: q.centerZ, radius: q.radius, magnitude: q.magnitude } : null;
  const hud = toHudFrame(state, self);
  hud.myTeam ??= assignedTeam;
  return {
    phase: state.phase as Phase, hud, teamCounts, players, cars, obstacles, quake, target, lastControl, orders, waiting,
    countdown: numeric(state.countdownTicksLeft) ? state.countdownTicksLeft : undefined,
    physics: readPhysics(state.physics, self),
    compass: state.compass === true,
    teamSize: state.teamSize === 1 ? 1 : MAX_PLAYERS_PER_TEAM,
    winners: winnersOf(state, hud.scores),
  };
}

export type GameFrame = NonNullable<ReturnType<typeof readGameState>>;
