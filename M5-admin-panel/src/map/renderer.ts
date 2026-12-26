// Canvas 2D renderer for the admin live map (M5-3).

import {
  NODES, SEGMENTS, STORES, TEAM_COLORS,
  SEGMENT_LENGTH, segmentById, segmentToWorld, WORLD_SIZE,
} from './city.ts';
import { project, ROAD_SCALE, unproject } from './projection.ts';
import { LANE_WIDTH, ROAD_HALF } from './grid-constants.ts';
import type { AdminState } from '../comm/protocol.ts';
import type { DragSpan, HitResult, ToolType } from './types.ts';
import { obstacleAppearance } from './obstacle-appearance.ts';
import { dragPreview } from './hit-test.ts';

const ROAD_WIDTH = ROAD_HALF * 2;
const BADGE_RADIUS = 12;
const BADGE_OFFSET = 16;
const BG_COLOR = '#245044';
const ROAD_COLOR = '#26323e';
const LANE_DASH = [4, 6];                      // in metres — scaled later
const LANE_CENTER_COLOR = '#f2c667';
const LANE_EDGE_COLOR = '#a6b7c4';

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

  private badgePosition(x: number, z: number) {
    const margin = (BADGE_RADIUS + 2) * this.dpr;
    const px = Math.max(margin, Math.min(this.canvas.width - margin, this.wx(x)));
    const pz = this.wz(z);
    const offset = BADGE_OFFSET * this.dpr;
    return { px, py: pz - offset < margin ? pz + offset : pz - offset };
  }

  obstacleAt(x: number, z: number, obstacles: AdminState['obstacles']) {
    let nearest: AdminState['obstacles'][number] | undefined;
    let best = Infinity;
    for (const obstacle of obstacles) {
      const point = segmentToWorld(obstacle.segment, obstacle.lane, obstacle.pos);
      const dx = (this.wx(x) - this.wx(point.x)) / this.dpr;
      const dy = (this.wz(z) - this.wz(point.z)) / this.dpr;
      const { px, py } = this.badgePosition(point.x, point.z);
      const badge = Math.hypot(this.wx(x) - px, this.wz(z) - py) / this.dpr;
      const distance = Math.min(Math.hypot(dx, dy), badge);
      if (distance <= BADGE_RADIUS + 2 && distance < best) {
        best = distance;
        nearest = obstacle;
      }
    }
    return nearest;
  }

  /** Convert world metres to canvas pixels. */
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
    this.drawScene(ctx, state, target, quakeZone);
    if (this.overlay.span) this.drawSpan(ctx, this.overlay.span, this.overlay.spanColor);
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

    // 3. Intersections
    this.drawIntersections(ctx);

    // 4. Lane markings remain readable above the earthquake region.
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
      this.drawDiamond(ctx, dp.x, dp.z, 13, '#ff9800');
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
      this.drawCircle(ctx, p.x, p.z, 10, color);
      // Player id label
      ctx.fillStyle = p.team === 3 ? '#101820' : '#ffffff';
      ctx.font = `bold ${12 * this.dpr}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(p.id), this.wx(p.x), this.wz(p.z));
      if (p.fallen) this.drawX(ctx, p.x, p.z, 16, '#ff5959');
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

  private drawRoads(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = ROAD_COLOR;
    for (const seg of SEGMENTS) {
      if (seg.dir === 'EW') {
        ctx.fillRect(
          this.wx(seg.ax), this.wz(seg.az - ROAD_HALF),
          this.wLen(SEGMENT_LENGTH), this.wLen(ROAD_WIDTH * ROAD_SCALE),
        );
      } else {
        ctx.fillRect(
          this.wx(seg.ax - ROAD_HALF), this.wz(seg.az),
          this.wLen(ROAD_WIDTH * ROAD_SCALE), this.wLen(SEGMENT_LENGTH),
        );
      }
    }
  }

  private drawIntersections(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = ROAD_COLOR;
    for (const node of NODES) {
      ctx.fillRect(
        this.wx(node.x - ROAD_HALF), this.wz(node.z - ROAD_HALF),
        this.wLen(ROAD_WIDTH * ROAD_SCALE), this.wLen(ROAD_WIDTH * ROAD_SCALE),
      );
    }
  }

  private drawLaneMarkings(ctx: CanvasRenderingContext2D): void {
    const dash = LANE_DASH.map((d) => this.wLen(d));

    for (const seg of SEGMENTS) {
      // Centre line (yellow, solid)
      ctx.strokeStyle = LANE_CENTER_COLOR;
      ctx.lineWidth = this.dpr * 1.2;
      ctx.setLineDash([]);
      this.strokeSegmentLine(ctx, seg, 0);

      // Edge lane dividers (white, dashed)
      ctx.strokeStyle = LANE_EDGE_COLOR;
      ctx.lineWidth = this.dpr * 0.8;
      ctx.setLineDash(dash);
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

  private drawCar(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    // The feed has positions only. Orient the car along the closest road.
    const gap = (v: number) => Math.abs(v - Math.round(v / SEGMENT_LENGTH) * SEGMENT_LENGTH);
    ctx.save();
    ctx.translate(this.wx(x), this.wz(z));
    if (gap(x) < gap(z)) ctx.rotate(Math.PI / 2);
    ctx.scale(this.dpr, this.dpr);
    ctx.fillStyle = '#c1d4e3';
    ctx.beginPath();
    ctx.roundRect(-5.5, -3, 11, 6, 1.5);
    ctx.fill();
    ctx.fillStyle = '#38536b';
    ctx.fillRect(-3.5, -2, 1.5, 4);
    ctx.fillRect(2, -2, 1.5, 4);
    ctx.restore();
  }

  private drawStores(ctx: CanvasRenderingContext2D): void {
    const size = 18;
    for (const store of STORES) {
      this.drawRect(ctx, store.x, store.z, size, size, store.color);
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, x: number, z: number, type: string): void {
    const { color, icon } = obstacleAppearance(type);
    const { dpr } = this;
    const r = BADGE_RADIUS * dpr;
    const px = this.wx(x);
    const pz = this.wz(z);
    const { px: badgeX, py: badgeY } = this.badgePosition(x, z);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25 * dpr;
    ctx.beginPath();
    ctx.moveTo(badgeX, badgeY);
    ctx.lineTo(px, pz);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, pz, 1.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, r, 0, Math.PI * 2);
    ctx.fillStyle = '#101820';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `${16 * dpr}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, badgeX, badgeY);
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

    ctx.fillStyle = 'rgba(116, 221, 197, .32)';
    ctx.fillRect(left, top, width, height);
    ctx.strokeStyle = '#9af1dc';
    ctx.lineWidth = this.dpr * (ctx === this.ctx ? 1 : 0.4);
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
    ctx.fillStyle = 'rgba(116, 221, 197, .55)';
    ctx.fill();
    ctx.restore();
  }

  /** The stretch of road that the admin is dragging, with its length in metres. */
  private drawSpan(ctx: CanvasRenderingContext2D, span: DragSpan, color: string): void {
    const { end, pos, length } = dragPreview(span);
    if (length === undefined) return;
    this.drawStretch(ctx, span.segment, span.lane, span.from, end, color, 0.7);
    // The lens has its own unscaled measurement below the view.
    if (ctx !== this.ctx) return;
    const mid = segmentToWorld(span.segment, span.lane, pos);
    ctx.save();
    ctx.font = `bold ${11 * this.dpr}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const text = `${length} m`;
    const px = this.wx(mid.x);
    const pz = this.wz(mid.z) - 8 * this.dpr;
    const w = ctx.measureText(text).width + 10 * this.dpr;
    ctx.fillStyle = '#101820';
    ctx.fillRect(px - w / 2, pz - 15 * this.dpr, w, 16 * this.dpr);
    ctx.fillStyle = '#ffffff';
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
    ctx.save();
    ctx.font = `${emphasis ? 'bold ' : ''}${(emphasis ? 12 : 10) * this.dpr}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(name).width + 8 * this.dpr;
    const gap = 14 * this.dpr;
    const px = this.wx(x) + gap + w > this.canvas.width ? this.wx(x) - gap - w : this.wx(x) + gap;
    const pz = this.wz(z) < 20 * this.dpr ? this.wz(z) + gap : this.wz(z) - 11 * this.dpr;
    ctx.fillStyle = 'rgba(16, 24, 32, .78)';
    ctx.fillRect(px - 3 * this.dpr, pz - 7 * this.dpr, w, 14 * this.dpr);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, px + this.dpr, pz);
    ctx.restore();
  }

  // ── Primitive helpers ─────────────────────────────────────────

  private drawCircle(ctx: CanvasRenderingContext2D, x: number, z: number, radius: number, color: string): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(this.wx(x), this.wz(z), radius * this.dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#101820';
    ctx.lineWidth = 1.5 * this.dpr;
    ctx.stroke();
  }

  private drawDiamond(ctx: CanvasRenderingContext2D, x: number, z: number, size: number, color: string): void {
    const r = size * this.dpr / 2;
    const px = Math.max(r, Math.min(this.canvas.width - r, this.wx(x)));
    const pz = Math.max(r, Math.min(this.canvas.height - r, this.wz(z)));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(px, pz - r);
    ctx.lineTo(px + r, pz);
    ctx.lineTo(px, pz + r);
    ctx.lineTo(px - r, pz);
    ctx.closePath();
    ctx.fill();
  }

  private drawRect(ctx: CanvasRenderingContext2D, x: number, z: number, w: number, h: number, color: string): void {
    ctx.fillStyle = color;
    ctx.fillRect(this.wx(x) - w * this.dpr / 2, this.wz(z) - h * this.dpr / 2, w * this.dpr, h * this.dpr);
  }

  private drawX(ctx: CanvasRenderingContext2D, x: number, z: number, size: number, color: string): void {
    const r = size * this.dpr / 2;
    const px = this.wx(x);
    const pz = this.wz(z);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, this.wLen(0.8));
    ctx.beginPath();
    ctx.moveTo(px - r, pz - r);
    ctx.lineTo(px + r, pz + r);
    ctx.moveTo(px + r, pz - r);
    ctx.lineTo(px - r, pz + r);
    ctx.stroke();
  }
}
