// Canvas 2D renderer for the admin live map (M5-3).

import {
  GRID_LINES, PITCH, SEGMENTS, STORES,
  SEGMENT_LENGTH, segmentById, segmentToWorld, WORLD_SIZE,
} from './city.ts';
import { LANE_WIDTH, ROAD_HALF } from './grid-constants.ts';
import { project, ROAD_SCALE, unproject } from './projection.ts';
import type { IconNode } from 'lucide';
import type { AdminState } from '../comm/protocol.ts';
import type { DragSpan, HitResult, ToolType } from './types.ts';
import { obstacleAppearance } from './obstacle-appearance.ts';
import { dragPreview, hitTest, isJunction, onStretch } from './hit-test.ts';
import { loadStoreLogos } from './store-logos.ts';
import { paintTown, type Paint } from './town.ts';
import { nearestPlayer } from './map-model.ts';
import { CourierBike } from '../ui/icons.ts';

const ROAD_WIDTH = ROAD_HALF * 2;              // 14 m
/** The sign of an obstacle, in CSS pixels: half its side, and how far its middle is from the road. */
const BADGE_RADIUS = 13;
const BADGE_OFFSET = 22;
/** The radius of a player, in metres of the drawing: half of the road (28) across. On a small map it stays this many pixels, so the motorcycle in it can be read. */
const PLAYER_RADIUS = 7;
const PLAYER_MIN_PX = 10;
/** The name of a player shows while the mouse is this near to the player or to their package. */
const NAME_REACH_PX = 14;
/** Signs and names grow less than the road in the lens, so they do not cover the lanes. */
const LENS_MARK_SCALE = 0.55;
// The city of the game (CITY_COLORS in M4), a little darker, so names and plates stand out.
const INK = '#17141f';
const CREAM = '#fff4dc';
const HOVER_COLOR = '#ffc21a';
const BG_COLOR = '#4d6b3c';
const ROAD_COLOR = '#3a3f47';
const BLOCK_COLOR = '#6d9150';
const NAME_FONT = 'Rowdies, system-ui, sans-serif';
const KERB_COLOR = '#c9c4b8';
const LINE_YELLOW = '#f2c94c';
const LINE_WHITE = '#f4f4f0';

// The street as it is drawn, in metres of the drawing (a road is ROAD_SCALE times as wide there).
const STREET_HALF = ROAD_HALF * ROAD_SCALE;
const STREET_LANE = LANE_WIDTH * ROAD_SCALE;
/** The concrete edge beside the asphalt, and how round its corners are. */
const KERB = 2.5;
const CORNER = 2;
/** The white line along the edge of the road, this far inside the asphalt. */
const EDGE_LINE = 1.5;
const LINES_FROM = STREET_HALF + 3.5;
const LANE_DASHES = 5;

/** The box of the HUD (`hud-load-icon` in M4): sides and lid, and the greyer card below a tint (brown makes blue grey). */
const BOX: ReadonlyArray<readonly [Path2D, string, string]> = typeof Path2D === 'undefined' ? [] : [
  [new Path2D('M12 2 22 7v10l-10 5L2 17V7Z'), '#b9732f', '#6b5a4a'],
  [new Path2D('M12 2 22 7l-10 5L2 7Z'), '#f0c08a', '#f4e6cf'],
];

/** What is drawn above the city for the tool in hand. */
export interface MapOverlay {
  tool: ToolType['kind'];
  /** The stretch being dragged, with the colour of the obstacle. */
  span: DragSpan | null;
  spanColor: string;
  /** The player who gets the obstacles of the admin: only this one has a ring. */
  target: number | null;
  /** The players that are in the game, with their names (the empty places of the server are not drawn). */
  players: ReadonlyMap<number, string>;
  colors: ReadonlyMap<number, string>;
  /** Where the mouse is, in world metres: the player or package there gets its name. */
  mouse: { x: number; z: number } | null;
}

const NO_OVERLAY: MapOverlay = { tool: 'none', span: null, spanColor: '#9af1dc', target: null, players: new Map(), colors: new Map(), mouse: null };

export class MapRenderer {
  private overlay: MapOverlay = NO_OVERLAY;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private scale = 1;
  private ox = 0;
  private oz = 0;
  private logos: HTMLCanvasElement[] = [];
  private readonly town: Paint[] = paintTown();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.resize();
  }

  /** Until the logos are there, a store is a plate in the colour of its team. */
  async loadLogos(): Promise<void> {
    this.logos = await loadStoreLogos();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    // Fit the 500 m city into the canvas; the padding holds the outer half road and its edge.
    const pad = Math.min(this.canvas.width, this.canvas.height) * 0.045;
    this.scale = Math.max(0, Math.min(this.canvas.width - pad * 2, this.canvas.height - pad * 2)) / WORLD_SIZE;
    this.ox = (this.canvas.width - WORLD_SIZE * this.scale) / 2;
    this.oz = (this.canvas.height - WORLD_SIZE * this.scale) / 2;
  }

  setOverlay(overlay: MapOverlay): void {
    this.overlay = overlay;
  }

  /** Distance in CSS pixels, so the clickable area follows the visible marker. */
  readonly screenDistance = (ax: number, az: number, bx: number, bz: number) =>
    Math.hypot(this.wx(ax) - this.wx(bx), this.wz(az) - this.wz(bz)) / this.dpr;

  /** The middle of a sign: above its place on the road, or below it at the top edge of the map. */
  private badgePosition(x: number, z: number): { px: number; py: number } {
    const margin = (BADGE_RADIUS + 2) * this.dpr;
    const px = Math.max(margin, Math.min(this.canvas.width - margin, this.wx(x)));
    const pz = this.wz(z);
    const offset = BADGE_OFFSET * this.dpr;
    return { px, py: pz - offset < margin ? pz + offset : pz - offset };
  }

  /** The obstacle under a click: its sign, its place on the road, or anywhere on a long one. */
  obstacleAt(x: number, z: number, obstacles: AdminState['obstacles']): AdminState['obstacles'][number] | undefined {
    let nearest: AdminState['obstacles'][number] | undefined;
    let best = BADGE_RADIUS + 2;
    const hit = hitTest(x, z);
    const inside = (at: { x: number; z: number }) => Math.abs(x - at.x) <= ROAD_HALF && Math.abs(z - at.z) <= ROAD_HALF;
    for (const obstacle of obstacles) {
      const point = segmentToWorld(obstacle.segment, obstacle.lane, obstacle.pos);
      const { px, py } = this.badgePosition(point.x, point.z);
      const distance = Math.min(
        // A sign that is under the mouse wins over the long obstacle below it.
        (isJunction(obstacle) ? inside(point) : hit && onStretch(hit, obstacle)) ? BADGE_RADIUS + 2 : Infinity,
        this.screenDistance(x, z, point.x, point.z),
        Math.hypot(this.wx(x) - px, this.wz(z) - py) / this.dpr,
      );
      if (distance <= best) {
        best = distance;
        nearest = obstacle;
      }
    }
    return nearest;
  }

  /** Convert world metres to canvas pixels. The roads are drawn wider than they are (projection.ts). */
  private wx(x: number): number { return this.ox + project(x) * this.scale; }
  private wz(z: number): number { return this.oz + project(z) * this.scale; }
  private wLen(m: number): number { return m * this.scale; }

  /** Convert canvas (clientX, clientY relative to canvas) to world (x, z). */
  canvasToWorld(clientX: number, clientY: number): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    const cx = (clientX - rect.left) * this.canvas.width / rect.width;
    const cy = (clientY - rect.top) * this.canvas.height / rect.height;
    return {
      x: unproject((cx - this.ox) / this.scale),
      z: unproject((cy - this.oz) / this.scale),
    };
  }

  draw(state: AdminState | null, quakeZone: number | undefined): void {
    this.drawScene(this.ctx, state, null, quakeZone);
    if (this.overlay.span) this.drawSpan(this.ctx, this.overlay.span, this.overlay.spanColor);
  }

  /** So much that a lane is 26 CSS pixels wide: all four lanes fit in the lens, on the small map and on the large one. */
  lensZoom(): number {
    return Math.max(2, 26 * this.dpr / this.wLen(STREET_LANE));
  }

  drawMagnified(
    ctx: CanvasRenderingContext2D,
    point: { x: number; z: number },
    zoom: number,
    state: AdminState | null,
    target: HitResult | null,
    quakeZone: number | undefined,
  ): void {
    const { width, height } = ctx.canvas;
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.setTransform(zoom, 0, 0, zoom, width / 2 - this.wx(point.x) * zoom, height / 2 - this.wz(point.z) * zoom);
    const { dpr } = this;
    this.dpr = dpr * LENS_MARK_SCALE;
    this.drawScene(ctx, state, target, quakeZone);
    if (this.overlay.span) this.drawSpan(ctx, this.overlay.span, this.overlay.spanColor);
    this.dpr = dpr;
    ctx.restore();
  }

  private drawScene(ctx: CanvasRenderingContext2D, state: AdminState | null, target: HitResult | null, quakeZone: number | undefined): void {
    if (this.scale === 0) return;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // 1. Background
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, w, h);

    // 2. Roads
    this.drawRoads(ctx);

    // 3. Lane markings remain readable above the earthquake region.
    if (quakeZone !== undefined) this.drawQuakeZone(ctx, quakeZone);
    this.drawLaneMarkings(ctx);
    if (target) this.drawHoverHighlight(ctx, target);

    // 5. Stores
    this.drawStores(ctx);

    if (!state) return;

    // 6. Delivery points
    for (const dp of state.deliveryPoints) {
      this.drawPackage(ctx, dp.x, dp.z, this.overlay.colors.get(dp.id)); // its id is the player it is for
    }

    // 7. NPC cars
    for (const car of state.npcCars) {
      this.drawCar(ctx, car.x, car.z);
    }

    // 8. Players: only those in the game (the server sends eight places, the empty ones have no name).
    for (const p of state.players) {
      if (!this.overlay.players.has(p.id)) continue;
      this.drawPlayer(ctx, p.x, p.z, this.overlay.colors.get(p.id) ?? CREAM);
      if (p.fallen) this.drawX(ctx, p.x, p.z);
    }

    // 9. Obstacle badges stay legible over moving traffic.
    const { mouse, tool } = this.overlay;
    const hot = mouse && tool === 'eraser' ? this.obstacleAt(mouse.x, mouse.z, state.obstacles) : undefined;
    for (const obs of state.obstacles) {
      const alpha = obs === hot ? 0.85 : 0.55;
      if (isJunction(obs)) {
        this.drawJunction(ctx, obs.segment, obs.pos, obstacleAppearance(obs.type).color, alpha);
      } else if (obs.length !== undefined && obs.length > 0) {
        const half = obs.length / 2 / SEGMENT_LENGTH;
        this.drawStretch(ctx, obs.segment, obs.lane, obs.pos - half, obs.pos + half, obstacleAppearance(obs.type).color, alpha);
      }
      const { x, z } = segmentToWorld(obs.segment, obs.lane, obs.pos);
      if (obs !== hot) this.drawObstacle(ctx, x, z, obs.type);
    }
    if (hot) { // last, so no other sign covers it
      const { x, z } = segmentToWorld(hot.segment, hot.lane, hot.pos);
      this.drawObstacle(ctx, x, z, hot.type, HOVER_COLOR);
    }

    // 10. The chosen player, over everything else.
    const chosen = state.players.find((p) => p.id === this.overlay.target);
    if (chosen && this.overlay.players.has(chosen.id)) this.drawTargetRing(ctx, chosen.x, chosen.z);

    // 11. Who is under the mouse: the colour says it, the name only on request.
    const named = this.underMouse(state);
    if (named) this.drawName(ctx, named.x, named.z, named.name, named.gap);
  }

  /** The player under the mouse, or the owner of the package there, and how much room the name leaves for it. */
  private underMouse(state: AdminState): { x: number; z: number; name: string; gap: number } | null {
    const { mouse, players } = this.overlay;
    if (!mouse) return null;
    const near = (list: AdminState['deliveryPoints'], gap: number) => {
      const id = nearestPlayer(list, players, mouse.x, mouse.z, NAME_REACH_PX, this.screenDistance);
      const at = list.find((p) => p.id === id);
      return at ? { x: at.x, z: at.z, name: players.get(at.id)!, gap } : null;
    };
    return near(state.players, this.playerRadius()) ?? near(state.deliveryPoints, this.packageSize() / 2);
  }

  // ── Layer helpers ───────────────────────────────────────────────

  private drawQuakeZone(ctx: CanvasRenderingContext2D, zone: number): void {
    const wholeBoard = zone === -1;
    const width = wholeBoard ? WORLD_SIZE : WORLD_SIZE / 3;
    const x = wholeBoard ? 0 : (zone % 3) * width;
    const z = wholeBoard ? 0 : Math.floor(zone / 3) * width;
    const w = this.wx(x + width) - this.wx(x);
    const h = this.wz(z + width) - this.wz(z);
    ctx.fillStyle = 'rgba(255, 107, 114, .26)';
    ctx.fillRect(this.wx(x), this.wz(z), w, h);
    ctx.strokeStyle = '#ff9ba0';
    ctx.lineWidth = this.dpr * 2;
    ctx.strokeRect(this.wx(x), this.wz(z), w, h);
  }

  /** One plate of asphalt with a concrete edge around it, and the 25 blocks on it; the roads are what stays between them. */
  private drawRoads(ctx: CanvasRenderingContext2D): void {
    const { dpr } = this;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5 * dpr;
    this.plate(ctx, -STREET_HALF - KERB, WORLD_SIZE + 2 * (STREET_HALF + KERB), CORNER + KERB, KERB_COLOR);
    this.plate(ctx, -STREET_HALF, WORLD_SIZE + 2 * STREET_HALF, CORNER, ROAD_COLOR);
    this.edgeLine(ctx, -STREET_HALF + EDGE_LINE, WORLD_SIZE + 2 * (STREET_HALF - EDGE_LINE), CORNER - EDGE_LINE);
    const block = PITCH - 2 * STREET_HALF;
    const lawn = block - 2 * KERB;
    for (let row = 0; row < GRID_LINES - 1; row++) {
      for (let col = 0; col < GRID_LINES - 1; col++) {
        const x = col * PITCH + STREET_HALF;
        const z = row * PITCH + STREET_HALF;
        this.edgeLine(ctx, x - EDGE_LINE, block + 2 * EDGE_LINE, CORNER + EDGE_LINE, z - EDGE_LINE);
        this.plate(ctx, x, block, CORNER, KERB_COLOR, z);
        ctx.fillStyle = BLOCK_COLOR;
        this.square(ctx, x + KERB, z + KERB, lawn, 1);
        ctx.fill();
      }
    }
    // The buildings are paths in metres of the drawing.
    ctx.translate(this.ox, this.oz);
    ctx.scale(this.scale, this.scale);
    ctx.lineWidth = 0.6;
    for (const { path, fill, line } of this.town) {
      ctx.fillStyle = fill;
      ctx.fill(path);
      if (line) ctx.stroke(path);
    }
    ctx.restore();
  }

  /** The white line at the edge of the asphalt. */
  private edgeLine(ctx: CanvasRenderingContext2D, x: number, size: number, radius: number, z = x): void {
    ctx.save();
    ctx.strokeStyle = LINE_WHITE;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = this.wLen(0.9);
    this.square(ctx, x, z, size, radius);
    ctx.stroke();
    ctx.restore();
  }

  /** A filled square with an ink line, in metres of the drawing. */
  private plate(ctx: CanvasRenderingContext2D, x: number, size: number, radius: number, color: string, z = x): void {
    this.square(ctx, x, z, size, radius);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
  }

  /** The path of a square with round corners, in metres of the drawing. */
  private square(ctx: CanvasRenderingContext2D, x: number, z: number, size: number, radius: number): void {
    ctx.beginPath();
    ctx.roundRect(this.ox + this.wLen(x), this.oz + this.wLen(z), this.wLen(size), this.wLen(size), this.wLen(radius));
  }

  /** The paint of a highway: a double yellow line, long dashes, stop lines and, where they can be read, arrows. */
  private drawLaneMarkings(ctx: CanvasRenderingContext2D): void {
    const lens = ctx !== this.ctx;
    const tracks = new Path2D();
    const yellow = new Path2D();
    const white = new Path2D();
    const arrows = new Path2D();
    const length = PITCH - 2 * LINES_FROM;
    const dash = length / (LANE_DASHES * 2 - 1);
    const withArrows = lens || this.wLen(STREET_LANE) >= 8 * this.dpr;
    for (const seg of SEGMENTS) {
      const east = seg.dir === 'EW';
      /** Canvas place of a point `along` the road and `side` metres to the right of its direction. */
      const at = (along: number, side: number): [number, number] => [
        this.ox + this.wLen(east ? seg.ax + along : seg.ax - side),
        this.oz + this.wLen(east ? seg.az + side : seg.az + along),
      ];
      /** A box of paint: from `along`, with its middle at `side`. */
      const paint = (path: Path2D, along: number, long: number, side: number, wide: number) => {
        const [x0, z0] = at(along, side - wide / 2);
        const [x1, z1] = at(along + long, side + wide / 2);
        path.rect(Math.min(x0, x1), z0, Math.abs(x1 - x0), z1 - z0);
      };
      for (const way of [-1, 1]) {
        paint(yellow, LINES_FROM, length, way * 0.9, 0.9);
        for (let k = 0; k < LANE_DASHES; k++) paint(white, LINES_FROM + 2 * k * dash, dash, way * STREET_LANE, 0.9);
        // The cars stop before the junction they drive to.
        paint(white, way > 0 ? PITCH - LINES_FROM : LINES_FROM - 1.4, 1.4, way * (STREET_HALF + 0.6) / 2, STREET_HALF - EDGE_LINE - 2.4);
        for (const lane of [0.5, 1.5]) {
          const side = way * lane * STREET_LANE;
          paint(tracks, STREET_HALF, PITCH - 2 * STREET_HALF, side, STREET_LANE * 0.5);
          if (!withArrows) continue;
          const tip = PITCH / 2 + way * 16;
          paint(arrows, Math.min(tip - way * 4, tip - way * 9), 5, side, 0.9);
          arrows.moveTo(...at(tip, side));
          arrows.lineTo(...at(tip - way * 4, side - 1.7));
          arrows.lineTo(...at(tip - way * 4, side + 1.7));
          arrows.closePath();
        }
      }
    }
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, .13)'; // the asphalt is darker where the tyres go
    ctx.fill(tracks);
    ctx.fillStyle = LINE_YELLOW;
    ctx.fill(yellow);
    // The lanes matter most while a tool is in hand and in the lens.
    ctx.globalAlpha = lens || this.overlay.tool !== 'none' ? 0.95 : 0.75;
    ctx.fillStyle = LINE_WHITE;
    ctx.fill(white);
    ctx.globalAlpha = 0.55;
    ctx.fill(arrows);
    ctx.restore();
  }

  /** A car of the traffic. The feed has positions only, so it is turned along the closest road. */
  private drawCar(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const gap = (v: number) => Math.abs(v - Math.round(v / PITCH) * PITCH);
    ctx.save();
    ctx.translate(this.wx(x), this.wz(z));
    if (gap(x) < gap(z)) ctx.rotate(Math.PI / 2);
    // 10.5 units wide with its line: a little less than a lane.
    const k = Math.max(0.5 * this.dpr, this.wLen(STREET_LANE * 0.95 / 10.5));
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.roundRect(-8, -4.5, 16, 9, 2.5);
    ctx.fillStyle = '#d9dde2';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillRect(-4, -3, 2, 6);
    ctx.fillRect(2, -3, 2, 6);
    ctx.restore();
  }

  /** The store of a team: its logo. */
  private drawStores(ctx: CanvasRenderingContext2D): void {
    const { dpr } = this;
    const half = Math.max(9 * dpr, this.wLen(17));
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5 * dpr;
    ctx.imageSmoothingQuality = 'high';
    for (const store of STORES) {
      const left = this.wx(store.x) - half;
      const top = this.wz(store.z) - half;
      const logo = this.logos[store.team];
      ctx.beginPath();
      ctx.roundRect(left, top, half * 2, half * 2, half * 0.3);
      ctx.fillStyle = store.color;
      ctx.fill();
      ctx.save();
      ctx.clip();
      if (logo) ctx.drawImage(logo, left, top, half * 2, half * 2);
      ctx.restore();
      ctx.stroke();
    }
    ctx.restore();
  }

  /** A sign with a white edge (gold under the mouse) and a short tip: the colour and the picture of the obstacle. */
  private drawObstacle(ctx: CanvasRenderingContext2D, x: number, z: number, type: string, edge = '#ffffff'): void {
    const { color, icon } = obstacleAppearance(type);
    const { dpr } = this;
    const px = this.wx(x);
    const pz = this.wz(z);
    const r = BADGE_RADIUS * dpr;
    const { px: badgeX, py: badgeY } = this.badgePosition(x, z);
    ctx.save();
    // White on the dark road: the tip is the place of the obstacle, not the sign, which can lie over another road.
    const down = Math.sign(pz - badgeY);
    ctx.fillStyle = edge;
    ctx.beginPath();
    ctx.roundRect(badgeX - r, badgeY - r, 2 * r, 2 * r, 5 * dpr);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(badgeX - 6 * dpr, badgeY + down * (r - dpr));
    ctx.lineTo(px, pz);
    ctx.lineTo(badgeX + 6 * dpr, badgeY + down * (r - dpr));
    ctx.fill();
    const inner = r - 2.5 * dpr;
    ctx.beginPath();
    ctx.roundRect(badgeX - inner, badgeY - inner, 2 * inner, 2 * inner, 3 * dpr);
    ctx.fillStyle = color;
    ctx.fill();
    const size = 18 * dpr;
    ctx.translate(badgeX - size / 2, badgeY - size / 2);
    ctx.scale(size / 24, size / 24);
    strokeIcon(ctx, icon);
    ctx.restore();
  }

  /** A road between its two junctions, in canvas pixels: the whole width, or one lane of it. */
  private roadBox(segment: number, lane = 0): { x: number; y: number; w: number; h: number } | null {
    const seg = segmentById(segment);
    if (!seg) return null;
    const middle = segmentToWorld(segment, lane, 0.5);
    const long = this.wLen(PITCH - 2 * STREET_HALF);
    const wide = this.wLen(lane === 0 ? 2 * STREET_HALF : STREET_LANE);
    const [w, h] = seg.dir === 'EW' ? [long, wide] : [wide, long];
    return { x: this.wx(middle.x) - w / 2, y: this.wz(middle.z) - h / 2, w, h };
  }

  /** The road under the mouse, only in the lens: the whole road is tinted gold, its lane more. */
  private drawHoverHighlight(ctx: CanvasRenderingContext2D, hit: HitResult): void {
    if (hit.node !== undefined) return this.drawJunction(ctx, hit.segment, hit.pos, HOVER_COLOR, 0.55);
    const road = this.roadBox(hit.segment);
    const lane = this.roadBox(hit.segment, hit.lane);
    if (!road || !lane) return;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 194, 26, .3)';
    ctx.fillRect(road.x, road.y, road.w, road.h);
    ctx.fillStyle = 'rgba(255, 194, 26, .55)';
    ctx.fillRect(lane.x, lane.y, lane.w, lane.h);
    ctx.restore();
  }

  /** The square where the roads cross, at the end of a road. */
  private drawJunction(ctx: CanvasRenderingContext2D, segment: number, end: number, color: string, alpha: number): void {
    const { x, z } = segmentToWorld(segment, 0, end);
    const half = this.wLen(STREET_HALF);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(this.wx(x) - half, this.wz(z) - half, 2 * half, 2 * half);
    ctx.restore();
  }

  /** The stretch of road that the admin is dragging, with its length in metres. */
  private drawSpan(ctx: CanvasRenderingContext2D, span: DragSpan, color: string): void {
    const { start, end, pos, length } = dragPreview(span);
    if (length === undefined) return;
    this.drawStretch(ctx, span.segment, span.lane, start, end, color, 0.7);
    if (ctx !== this.ctx) return; // the label under the lens has the length
    const mid = segmentToWorld(span.segment, span.lane, pos);
    ctx.save();
    ctx.font = `700 ${11 * this.dpr}px ${NAME_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const text = `${length.toLocaleString('tr-TR')} m`;
    const px = this.wx(mid.x);
    const pz = this.wz(mid.z) - 8 * this.dpr;
    const w = ctx.measureText(text).width + 10 * this.dpr;
    ctx.fillStyle = INK;
    ctx.fillRect(px - w / 2, pz - 15 * this.dpr, w, 16 * this.dpr);
    ctx.fillStyle = CREAM;
    ctx.fillText(text, px, pz);
    ctx.restore();
  }

  /** A thick line along one lane (the whole road: a band as wide as the road) from one position to another. */
  private drawStretch(ctx: CanvasRenderingContext2D, segment: number, lane: number, from: number, to: number, color: string, alpha: number): void {
    const a = segmentToWorld(segment, lane, Math.min(1, Math.max(0, Math.min(from, to))));
    const b = segmentToWorld(segment, lane, Math.min(1, Math.max(0, Math.max(from, to))));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineCap = 'butt';
    ctx.lineWidth = this.wLen((lane === 0 ? ROAD_WIDTH : LANE_WIDTH * 0.9) * ROAD_SCALE);
    ctx.beginPath();
    ctx.moveTo(this.wx(a.x), this.wz(a.z));
    ctx.lineTo(this.wx(b.x), this.wz(b.z));
    ctx.stroke();
    ctx.restore();
  }

  private drawTargetRing(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const { dpr } = this;
    ctx.save();
    for (const [color, width] of [[INK, 9], [HOVER_COLOR, 4.5]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * dpr;
      ctx.beginPath();
      ctx.arc(this.wx(x), this.wz(z), this.playerRadius() + 7 * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawName(ctx: CanvasRenderingContext2D, x: number, z: number, name: string, room: number): void {
    const { dpr } = this;
    ctx.save();
    ctx.font = `700 ${11 * dpr}px ${NAME_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const h = 17 * dpr;
    const w = ctx.measureText(name).width + 12 * dpr;
    const gap = room + 4 * dpr;
    // Above the player, but never outside the map.
    const left = Math.min(Math.max(2 * dpr, this.wx(x) - w / 2), this.canvas.width - w - 2 * dpr);
    const above = this.wz(z) - gap - h;
    const top = above < 2 * dpr ? this.wz(z) + gap : above;
    ctx.beginPath();
    ctx.roundRect(left, top, w, h, 5 * dpr);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.fillStyle = CREAM;
    ctx.fillText(name, left + 6 * dpr, top + h / 2 + dpr);
    ctx.restore();
  }

  // ── Primitive helpers ─────────────────────────────────────────

  private playerRadius(): number {
    return Math.max(PLAYER_MIN_PX * this.dpr, this.wLen(PLAYER_RADIUS));
  }

  /** A player: the motorcycle on the colour of the team, with a light ring and an ink line. The line is inside the radius. */
  private drawPlayer(ctx: CanvasRenderingContext2D, x: number, z: number, color: string): void {
    const r = this.playerRadius();
    for (const [part, fill] of [[1, INK], [0.9, CREAM], [0.78, color]] as const) {
      ctx.beginPath();
      ctx.arc(this.wx(x), this.wz(z), r * part, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    const size = r * 1.24;
    ctx.save();
    ctx.translate(this.wx(x) - size / 2, this.wz(z) - size / 2);
    ctx.scale(size / 24, size / 24);
    strokeIcon(ctx, CourierBike, isDark(color) ? CREAM : INK);
    ctx.restore();
  }

  private packageSize(): number {
    return Math.max(20 * this.dpr, this.wLen(18));
  }

  /** A delivery point: the cardboard box of the game screen, tinted with the colour of the player it is for. */
  private drawPackage(ctx: CanvasRenderingContext2D, x: number, z: number, tint?: string): void {
    const size = this.packageSize();
    ctx.save();
    ctx.translate(this.wx(x) - size / 2, this.wz(z) - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    for (const [d, fill, card] of BOX) {
      ctx.fillStyle = tint ? card : fill;
      ctx.fill(d);
      if (tint) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = tint;
        ctx.fill(d);
        ctx.globalAlpha = 1;
      }
      ctx.stroke(d);
    }
    ctx.restore();
  }

  /** A fallen courier: a cross over the dot. */
  private drawX(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const r = this.playerRadius() * 0.8;
    const px = this.wx(x);
    const pz = this.wz(z);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [color, width] of [[INK, 1], [CREAM, 0.45]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * r;
      ctx.beginPath();
      ctx.moveTo(px - r, pz - r);
      ctx.lineTo(px + r, pz + r);
      ctx.moveTo(px + r, pz - r);
      ctx.lineTo(px - r, pz + r);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Whether a colour (#rrggbb) needs light lines on it: the dark tones of Alelade and Götür do. */
function isDark(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as [number, number, number];
  return 0.3 * r + 0.59 * g + 0.11 * b < 110;
}

/** Draws a lucide icon (24 × 24) with lines in one colour. The obstacle icons are made of paths, boxes and circles. */
function strokeIcon(ctx: CanvasRenderingContext2D, icon: IconNode, color = INK): void {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [tag, a] of icon) {
    const path = new Path2D(tag === 'path' ? String(a.d) : undefined);
    if (tag === 'rect') path.roundRect(Number(a.x), Number(a.y), Number(a.width), Number(a.height), Number(a.rx ?? 0));
    else if (tag === 'circle') path.arc(Number(a.cx), Number(a.cy), Number(a.r), 0, Math.PI * 2);
    else if (tag === 'line') {
      path.moveTo(Number(a.x1), Number(a.y1));
      path.lineTo(Number(a.x2), Number(a.y2));
    }
    if (a.fill) ctx.fill(path);
    ctx.stroke(path);
  }
}
