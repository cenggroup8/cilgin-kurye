// Canvas 2D renderer for the admin live map (M5-3).

import {
  GRID_LINES, PITCH, SEGMENTS, STORES, TEAM_COLORS,
  SEGMENT_LENGTH, segmentById, segmentToWorld, WORLD_SIZE,
} from './city.ts';
import { LANE_WIDTH, ROAD_HALF } from './grid-constants.ts';
import { project, ROAD_SCALE, unproject } from './projection.ts';
import type { IconNode } from 'lucide';
import type { AdminState } from '../comm/protocol.ts';
import type { DragSpan, HitResult, ToolType } from './types.ts';
import { obstacleAppearance } from './obstacle-appearance.ts';
import { dragPreview, hitTest, onStretch } from './hit-test.ts';

const ROAD_WIDTH = ROAD_HALF * 2;              // 14 m
/** The sign of an obstacle, in CSS pixels: half its side, and how far its middle is from the road. */
const BADGE_RADIUS = 13;
const BADGE_OFFSET = 22;
/** Signs, dots and names grow less than the road in the lens, so they do not cover the lanes. */
const PLAYER_RADIUS = 9;
const LENS_MARK_SCALE = 0.55;
// The city of the game (CITY_COLORS in M4), a little darker, so names and plates stand out.
const INK = '#17141f';
const CREAM = '#fff4dc';
const BG_COLOR = '#4d6b3c';
const ROAD_COLOR = '#3a3f47';
const BLOCK_COLOR = '#6d9150';
const TREE_COLOR = '#4f7238';
const ROOF_COLORS = ['#b8674a', '#a99f8d', '#8d7f9c'];
const NAME_FONT = 'Rowdies, system-ui, sans-serif';
const LANE_DASH = [4, 6];                      // in metres — scaled later
const LANE_CENTER_COLOR = '#f2c94c';
const LANE_EDGE_COLOR = 'rgba(244, 244, 240, .6)';
const LANE_FAINT_COLOR = 'rgba(244, 244, 240, .2)';

/** The box of the HUD (`hud-load-icon` in M4): sides and lid. */
const BOX: ReadonlyArray<readonly [Path2D, string]> = typeof Path2D === 'undefined' ? [] : [
  [new Path2D('M12 2 22 7v10l-10 5L2 17V7Z'), '#b9732f'],
  [new Path2D('M12 2 22 7l-10 5L2 7Z'), '#f0c08a'],
];

/** What is drawn above the city for the tool in hand. */
export interface MapOverlay {
  tool: ToolType['kind'];
  /** The stretch being dragged, with the colour of the obstacle. */
  span: DragSpan | null;
  spanColor: string;
  /** The players that are in the game, with their names (the empty places of the server are not drawn). */
  players: ReadonlyMap<number, string>;
}

const NO_OVERLAY: MapOverlay = { tool: 'none', span: null, spanColor: '#9af1dc', players: new Map() };

export class MapRenderer {
  private overlay: MapOverlay = NO_OVERLAY;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private scale = 1;
  private ox = 0;
  private oz = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    // Fit the 500 m city into the canvas with some padding.
    const pad = Math.max(20 * dpr, Math.min(this.canvas.width, this.canvas.height) * 0.045);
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
    for (const obstacle of obstacles) {
      const point = segmentToWorld(obstacle.segment, obstacle.lane, obstacle.pos);
      const { px, py } = this.badgePosition(point.x, point.z);
      const distance = Math.min(
        // A sign that is under the mouse wins over the long obstacle below it.
        hit && onStretch(hit, obstacle) ? BADGE_RADIUS + 2 : Infinity,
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

  draw(state: AdminState | null, target: HitResult | null, quakeZone: number | undefined): void {
    this.drawScene(this.ctx, state, target, quakeZone);
    if (this.overlay.span) this.drawSpan(this.ctx, this.overlay.span, this.overlay.spanColor);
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
    if (target) {
      if (ctx !== this.ctx || this.overlay.tool === 'close_road') this.drawHoverHighlight(ctx, target);
      else if (this.overlay.tool === 'brush' || this.overlay.tool === 'eraser') this.drawCursor(ctx, target);
    }

    // 5. Stores
    this.drawStores(ctx);

    if (!state) return;

    // 6. Delivery points
    for (const dp of state.deliveryPoints) {
      this.drawPackage(ctx, dp.x, dp.z);
    }

    // 7. NPC cars
    for (const car of state.npcCars) {
      this.drawCar(ctx, car.x, car.z);
    }

    // 8. Players: only those in the game (the server sends eight places, the empty ones have no name).
    const pick = this.overlay.tool === 'obstacle_ahead';
    for (const p of state.players) {
      const name = this.overlay.players.get(p.id);
      if (name === undefined) continue;
      const color = TEAM_COLORS[p.team] ?? '#ffffff';
      if (pick) this.drawPickRing(ctx, p.x, p.z);
      this.drawDot(ctx, p.x, p.z, PLAYER_RADIUS, color, 2.5, CREAM);
      if (p.fallen) this.drawX(ctx, p.x, p.z);
      // The name next to the player, always: who is who on the map.
      this.drawName(ctx, p.x, p.z, name, pick);
    }

    // 9. Obstacle badges stay legible over moving traffic.
    for (const obs of state.obstacles) {
      if (obs.length !== undefined && obs.length > 0) {
        const half = obs.length / 2 / SEGMENT_LENGTH;
        this.drawStretch(ctx, obs.segment, obs.lane, obs.pos - half, obs.pos + half, obstacleAppearance(obs.type).color, 0.55);
      }
      const { x, z } = segmentToWorld(obs.segment, obs.lane, obs.pos);
      this.drawObstacle(ctx, x, z, obs.type);
    }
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

  /** One plate of asphalt with the 25 blocks on it; the roads are what stays between them. */
  private drawRoads(ctx: CanvasRenderingContext2D): void {
    const { dpr } = this;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.fillStyle = ROAD_COLOR;
    ctx.lineWidth = 2.5 * dpr;
    this.roundRect(ctx, -ROAD_HALF, -ROAD_HALF, WORLD_SIZE + ROAD_WIDTH, 10);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1.5 * dpr;
    for (let row = 0; row < GRID_LINES - 1; row++) {
      for (let col = 0; col < GRID_LINES - 1; col++) {
        const x = col * PITCH + ROAD_HALF;
        const z = row * PITCH + ROAD_HALF;
        ctx.fillStyle = BLOCK_COLOR;
        this.roundRect(ctx, x, z, PITCH - ROAD_WIDTH, 6);
        ctx.fill();
        ctx.stroke();
        // Four plots: a roof or a tree, always the same ones.
        for (let k = 0; k < 4; k++) {
          const px = x + 12 + (k % 2) * 36;
          const pz = z + 12 + (k >> 1) * 36;
          const kind = (row * 7 + col * 3 + k * 5) % 6;
          ctx.fillStyle = ROOF_COLORS[kind] ?? TREE_COLOR;
          ctx.globalAlpha = 0.75;
          if (kind < ROOF_COLORS.length) this.roundRect(ctx, px, pz, 26, 3);
          else {
            ctx.beginPath();
            ctx.arc(this.wx(px + 13), this.wz(pz + 13), (this.wx(px + 21 + kind) - this.wx(px + 13)), 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    }
    ctx.restore();
  }

  /** The path of a square with round corners, in metres. */
  private roundRect(ctx: CanvasRenderingContext2D, x: number, z: number, size: number, radius: number): void {
    ctx.beginPath();
    ctx.roundRect(this.wx(x), this.wz(z), this.wx(x + size) - this.wx(x), this.wz(z + size) - this.wz(z), this.wLen(radius));
  }

  private drawLaneMarkings(ctx: CanvasRenderingContext2D): void {
    const dash = LANE_DASH.map((d) => this.wLen(d));
    // The lanes matter while a tool is in hand and in the lens; else they are faint, so the map is calm.
    const strong = ctx !== this.ctx || this.overlay.tool !== 'none';
    ctx.setLineDash(dash);
    for (const seg of SEGMENTS) {
      ctx.strokeStyle = LANE_CENTER_COLOR;
      ctx.lineWidth = Math.max(this.dpr, this.wLen(0.6));
      this.strokeSegmentLine(ctx, seg, 0);
      ctx.strokeStyle = strong ? LANE_EDGE_COLOR : LANE_FAINT_COLOR;
      ctx.lineWidth = Math.max(1, this.wLen(0.3));
      for (const offset of [LANE_WIDTH, -LANE_WIDTH]) {
        this.strokeSegmentLine(ctx, seg, offset);
      }
    }
    ctx.setLineDash([]);
  }

  private strokeSegmentLine(ctx: CanvasRenderingContext2D, seg: typeof SEGMENTS[number], perpOffset: number): void {
    ctx.beginPath();
    if (seg.dir === 'EW') {
      ctx.moveTo(this.wx(seg.ax + ROAD_HALF), this.wz(seg.az + perpOffset));
      ctx.lineTo(this.wx(seg.bx - ROAD_HALF), this.wz(seg.bz + perpOffset));
    } else {
      ctx.moveTo(this.wx(seg.ax - perpOffset), this.wz(seg.az + ROAD_HALF));
      ctx.lineTo(this.wx(seg.bx - perpOffset), this.wz(seg.bz - ROAD_HALF));
    }
    ctx.stroke();
  }

  /** A car of the traffic. The feed has positions only, so it is turned along the closest road. */
  private drawCar(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const gap = (v: number) => Math.abs(v - Math.round(v / PITCH) * PITCH);
    ctx.save();
    ctx.translate(this.wx(x), this.wz(z));
    if (gap(x) < gap(z)) ctx.rotate(Math.PI / 2);
    const k = Math.max(this.dpr, this.wLen(1.1));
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

  /** The store of a team: a plate in its colour with a striped awning. */
  private drawStores(ctx: CanvasRenderingContext2D): void {
    const { dpr } = this;
    const half = Math.max(9 * dpr, this.wLen(17));
    for (const store of STORES) {
      const left = this.wx(store.x) - half;
      const top = this.wz(store.z) - half;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(left, top, half * 2, half * 2, 4 * dpr);
      ctx.fillStyle = store.color;
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = CREAM;
      for (const k of [0, 2]) ctx.fillRect(left + (k + 0.5) * half * 0.5, top, half * 0.5, half * 0.75);
      ctx.fillStyle = INK;
      ctx.fillRect(left, top + half * 0.75, half * 2, 1.5 * dpr);
      ctx.fillRect(left + half * 0.65, top + half * 1.2, half * 0.7, half);
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5 * dpr;
      ctx.beginPath();
      ctx.roundRect(left, top, half * 2, half * 2, 4 * dpr);
      ctx.stroke();
    }
  }

  /** A sign on a pole: the colour and the picture of the obstacle. */
  private drawObstacle(ctx: CanvasRenderingContext2D, x: number, z: number, type: string): void {
    const { color, icon } = obstacleAppearance(type);
    const { dpr } = this;
    const px = this.wx(x);
    const pz = this.wz(z);
    const r = BADGE_RADIUS * dpr;
    const { px: badgeX, py: badgeY } = this.badgePosition(x, z);
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3 * dpr;
    ctx.beginPath();
    ctx.moveTo(badgeX, badgeY);
    ctx.lineTo(px, pz);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(badgeX - r, badgeY - r, 2 * r, 2 * r, 5 * dpr);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2.5 * dpr;
    ctx.stroke();
    const size = 18 * dpr;
    ctx.translate(badgeX - size / 2, badgeY - size / 2);
    ctx.scale(size / 24, size / 24);
    strokeIcon(ctx, icon);
    ctx.restore();
  }

  private drawHoverHighlight(ctx: CanvasRenderingContext2D, hit: HitResult): void {
    const seg = segmentById(hit.segment);
    if (!seg) return;

    const half = hit.lane === 0 ? ROAD_HALF : LANE_WIDTH / 2;
    const { x, z } = segmentToWorld(seg.id, hit.lane, 0);
    const horizontal = seg.dir === 'EW';
    const left = this.wx(horizontal ? x : x - half);
    const top = this.wz(horizontal ? z - half : z);
    const width = this.wLen(horizontal ? SEGMENT_LENGTH : 2 * half * ROAD_SCALE);
    const height = this.wLen(horizontal ? 2 * half * ROAD_SCALE : SEGMENT_LENGTH);

    ctx.fillStyle = 'rgba(255, 194, 26, .32)';
    ctx.fillRect(left, top, width, height);
    ctx.strokeStyle = '#ffc21a';
    ctx.lineWidth = this.dpr;
    ctx.strokeRect(left, top, width, height);
  }

  /** A small ring where the brush will put the obstacle. Not the whole lane: the obstacle is a point or a stretch. */
  private drawCursor(ctx: CanvasRenderingContext2D, hit: HitResult): void {
    const { x, z } = segmentToWorld(hit.segment, hit.lane, hit.pos);
    const px = this.wx(x);
    const pz = this.wz(z);
    const r = 6 * this.dpr;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5 * this.dpr;
    ctx.beginPath();
    ctx.arc(px, pz, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 194, 26, .6)';
    ctx.fill();
    ctx.restore();
  }

  /** The stretch of road that the admin is dragging, with its length in metres. */
  private drawSpan(ctx: CanvasRenderingContext2D, span: DragSpan, color: string): void {
    const { end, pos, length } = dragPreview(span);
    if (length === undefined) return;
    this.drawStretch(ctx, span.segment, span.lane, span.from, end, color, 0.7);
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

  private drawPickRing(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    ctx.save();
    ctx.strokeStyle = '#ce93d8';
    ctx.lineWidth = 2 * this.dpr;
    ctx.setLineDash([4 * this.dpr, 3 * this.dpr]);
    ctx.beginPath();
    ctx.arc(this.wx(x), this.wz(z), 14 * this.dpr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawName(ctx: CanvasRenderingContext2D, x: number, z: number, name: string, emphasis: boolean): void {
    const { dpr } = this;
    ctx.save();
    ctx.font = `700 ${(emphasis ? 13 : 11) * dpr}px ${NAME_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const h = (emphasis ? 20 : 17) * dpr;
    const w = ctx.measureText(name).width + 12 * dpr;
    const gap = Math.max(PLAYER_RADIUS * dpr, this.wLen(PLAYER_RADIUS)) + 4 * dpr;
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

  /** A dot of `radius` metres, but never too small to see, with an ink line (and a light ring inside it). */
  private drawDot(ctx: CanvasRenderingContext2D, x: number, z: number, radius: number, color: string, line: number, ring?: string): void {
    const { dpr } = this;
    const r = Math.max(radius * dpr, this.wLen(radius));
    ctx.beginPath();
    ctx.arc(this.wx(x), this.wz(z), r, 0, Math.PI * 2);
    ctx.fillStyle = ring ?? color;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = line * dpr;
    ctx.stroke();
    if (!ring) return;
    ctx.beginPath();
    ctx.arc(this.wx(x), this.wz(z), r - 2.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  /** A delivery point: the cardboard box of the game screen. */
  private drawPackage(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const size = Math.max(20 * this.dpr, this.wLen(18));
    ctx.save();
    ctx.translate(this.wx(x) - size / 2, this.wz(z) - size / 2);
    ctx.scale(size / 24, size / 24);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    for (const [d, fill] of BOX) {
      ctx.fillStyle = fill;
      ctx.fill(d);
      ctx.stroke(d);
    }
    ctx.restore();
  }

  /** A fallen courier: a cross over the dot. */
  private drawX(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const r = Math.max(5 * this.dpr, this.wLen(5));
    const px = this.wx(x);
    const pz = this.wz(z);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [color, width] of [[INK, 6], [CREAM, 2.5]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * this.dpr;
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

/** Draws a lucide icon (24 × 24) with ink lines. The obstacle icons are made of paths, boxes and circles. */
function strokeIcon(ctx: CanvasRenderingContext2D, icon: IconNode): void {
  ctx.strokeStyle = INK;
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
    ctx.stroke(path);
  }
}
