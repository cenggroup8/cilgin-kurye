/**
 * The ground that the colliders give (M3-2, step 5): water puddle, slow zone of an accident and
 * the earthquake area. `colliderSurface(world, base)` gives a `SurfaceProvider` that takes the
 * ground of `base` and only makes it worse: the grip is the lowest of all, the speed limit is the
 * lowest of all (null = none). It reads the obstacle list and the earthquake area from the scene
 * (the fourth argument; the motorcycle stages give `ctx.input`), so the server and the predictor
 * on the phone, which run the same stages with the same scene, get the same ground.
 *
 * All sizes are TAHMİN, see constants.ts:
 * - puddle: with a lane, a rectangle PUDDLE_LANE_WIDTH_M wide and PUDDLE_LENGTH_M long around that lane,
 *   moved in when it would lie on the sidewalk (obstacles.ts); without a lane, the road itself (PUDDLE_ROAD_WIDTH_M) across.
 *   grip = min(base, params.gripPuddle): a puddle never gives more grip than the road.
 * - accident: a circle of ACCIDENT_SLOW_RADIUS_M around the centre of the accident (the same
 *   centre as its solid shape), for all lanes and both directions; speed limit
 *   params.accidentSpeed (admin parameter obstacles.accident.speed_mps, start 5). The stages
 *   only apply the limit to the FORWARD speed.
 * - earthquake: inside the circle (x, y, radius) the grip is params.gripQuake. `strength` is not
 *   used (decision of LatifY, #80). No earthquake (null): no effect.
 * The border of every area belongs to the area (<=). The point is the centre of the motorcycle.
 *
 * `obstacles.<type>.effect` is not used here: PR #89 (M1-5) removes it for road work and puddle (the
 * puddle grip is physics.grip_puddle) and replaces the one of the accident by obstacles.accident.speed_mps,
 * which is params.accidentSpeed. `obstacles.heavy_traffic.effect` belongs to the NPC traffic (M3-4).
 *
 * Without a graph (`world.graph` null) the obstacles have no effect and nothing is thrown; the
 * earthquake does not need the graph. Without a scene (the old three argument call) only `base`.
 */
import { ACCIDENT_SLOW_RADIUS_M, PUDDLE_LANE_WIDTH_M, PUDDLE_LENGTH_M, PUDDLE_ROAD_WIDTH_M } from './constants.js';
import { obstacleSites, type ObstacleSite } from './obstacles.js';
import { normalRoad, type PhysicsWorld, type SurfaceProvider } from '../world.js';

/** Is the point inside the rectangle (inclusive)? `length` is along the heading. */
function inRectangle(x: number, y: number, site: ObstacleSite, length: number, width: number): boolean {
  const dx = x - site.x;
  const dy = y - site.y;
  const cos = Math.cos(site.heading);
  const sin = Math.sin(site.heading);
  const along = cos * dx + sin * dy;
  const across = -sin * dx + cos * dy;
  // A hair of slack for the rounding of the rotation, so that a point exactly on the border is inside.
  const eps = 1e-9;
  return Math.abs(along) <= length / 2 + eps && Math.abs(across) <= width / 2 + eps;
}

export function colliderSurface(world: PhysicsWorld, base: SurfaceProvider = normalRoad): SurfaceProvider {
  return (x, y, params, scene) => {
    const ground = base(x, y, params, scene);
    if (!scene) return ground;
    let grip = ground.grip;
    let speedCap = ground.speedCap;

    const quake = scene.quake;
    if (quake && Math.hypot(x - quake.x, y - quake.y) <= quake.radius) grip = Math.min(grip, params.gripQuake);

    const graph = world.graph;
    if (graph) {
      for (const site of obstacleSites(scene.obstacles, graph)) {
        if (site.type === 'puddle') {
          const width = site.wholeRoad ? PUDDLE_ROAD_WIDTH_M : PUDDLE_LANE_WIDTH_M;
          if (inRectangle(x, y, site, site.length ?? PUDDLE_LENGTH_M, width)) grip = Math.min(grip, params.gripPuddle);
        } else if (site.type === 'accident') {
          if (Math.hypot(x - site.x, y - site.y) <= ACCIDENT_SLOW_RADIUS_M) {
            speedCap = speedCap === null ? params.accidentSpeed : Math.min(speedCap, params.accidentSpeed);
          }
        }
      }
    }
    return { grip, speedCap };
  };
}
