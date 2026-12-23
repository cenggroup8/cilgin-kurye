// Canvas 2D renderer for the admin live map (M5-3).

import {
  NODES, SEGMENTS, STORES, TEAM_COLORS,
  SEGMENT_LENGTH, segmentById, segmentToWorld, WORLD_SIZE,
} from './city.ts';
import { LANE_WIDTH, ROAD_HALF } from './grid-constants.ts';
import type { AdminState } from '../comm/protocol.ts';
import type { DragSpan, HitResult, ToolType } from './types.ts';
import { obstacleAppearance } from './obstacle-appearance.ts';
import { MAX_DRAW_LENGTH_M, MIN_DRAG_M } from './hit-test.ts';

const ROAD_WIDTH = ROAD_HALF * 2;              // 14 m
const BG_COLOR = '#2e4a2e';
const ROAD_COLOR = '#3a3a3a';
const LANE_DASH = [4, 6];                      // in metres — scaled later
const LANE_CENTER_COLOR = '#cccc44';
const LANE_EDGE_COLOR = '#cccccc';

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
    const pad = 20 * dpr;
    this.scale = Math.max(0, Math.min(this.canvas.width - pad * 2, this.canvas.height - pad * 2)) / WORLD_SIZE;
    this.ox = (this.canvas.width - WORLD_SIZE * this.scale) / 2;
    this.oz = (this.canvas.height - WORLD_SIZE * this.scale) / 2;
  }

  setOverlay(overlay: MapOverlay): void {
    this.overlay = overlay;
  }

  /** Convert world metres to canvas pixels. */
  private wx(x: number): number { return this.ox + x * this.scale; }
  private wz(z: number): number { return this.oz + z * this.scale; }
  private wLen(m: number): number { return m * this.scale; }

  /** Convert canvas (clientX, clientY relative to canvas) to world (x, z). */
  canvasToWorld(clientX: number, clientY: number): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    const cx = (clientX - rect.left) * this.canvas.width / rect.width;
    const cy = (clientY - rect.top) * this.canvas.height / rect.height;
    return {
      x: (cx - this.ox) / this.scale,
      z: (cy - this.oz) / this.scale,
    };
  }

  draw(state: AdminState | null, target: HitResult | null, quakeZone: number | undefined): void {
    this.drawScene(this.ctx, state, target, quakeZone);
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
      if (this.overlay.tool === 'close_road') this.drawHoverHighlight(ctx, target);
      else if (this.overlay.tool === 'brush' || this.overlay.tool === 'eraser') this.drawCursor(ctx, target);
    }
    if (this.overlay.span) this.drawSpan(ctx, this.overlay.span, this.overlay.spanColor);

    // 5. Stores
    this.drawStores(ctx);

    if (!state) return;

    // 6. Delivery points
    for (const dp of state.deliveryPoints) {
      this.drawDiamond(ctx, dp.x, dp.z, 6, '#ff9800');
    }

    // 7. NPC cars
    for (const car of state.npcCars) {
      this.drawRect(ctx, car.x, car.z, 3, 2, '#78909c');
    }

    // 8. Players: only those in the game (the server sends eight places, the empty ones have no name).
    const pick = this.overlay.tool === 'obstacle_ahead';
    for (const p of state.players) {
      const name = this.overlay.players.get(p.id);
      if (name === undefined) continue;
      const color = TEAM_COLORS[p.team] ?? '#ffffff';
      if (p.fallen) {
        this.drawX(ctx, p.x, p.z, 5, '#f44336');
      }
      if (pick) this.drawPickRing(ctx, p.x, p.z);
      this.drawCircle(ctx, p.x, p.z, 4, color);
      // Player id label
      ctx.fillStyle = '#ffffff';
      ctx.font = `${Math.max(10, this.wLen(3))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(p.id), this.wx(p.x), this.wz(p.z));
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
    const size = this.wLen(width);
    ctx.fillStyle = 'rgba(255, 107, 114, .26)';
    ctx.fillRect(this.wx(x), this.wz(z), size, size);
    ctx.strokeStyle = '#ff9ba0';
    ctx.lineWidth = this.dpr * 2;
    ctx.strokeRect(this.wx(x), this.wz(z), size, size);
  }

  private drawRoads(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = ROAD_COLOR;
    for (const seg of SEGMENTS) {
      if (seg.dir === 'EW') {
        ctx.fillRect(
          this.wx(seg.ax), this.wz(seg.az - ROAD_HALF),
          this.wLen(SEGMENT_LENGTH), this.wLen(ROAD_WIDTH),
        );
      } else {
        ctx.fillRect(
          this.wx(seg.ax - ROAD_HALF), this.wz(seg.az),
          this.wLen(ROAD_WIDTH), this.wLen(SEGMENT_LENGTH),
        );
      }
    }
  }

  private drawIntersections(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = ROAD_COLOR;
    for (const node of NODES) {
      ctx.fillRect(
        this.wx(node.x - ROAD_HALF), this.wz(node.z - ROAD_HALF),
        this.wLen(ROAD_WIDTH), this.wLen(ROAD_WIDTH),
      );
    }
  }

  private drawLaneMarkings(ctx: CanvasRenderingContext2D): void {
    const dash = LANE_DASH.map((d) => this.wLen(d));

    for (const seg of SEGMENTS) {
      // Centre line (yellow, solid)
      ctx.strokeStyle = LANE_CENTER_COLOR;
      ctx.lineWidth = Math.max(1, this.wLen(0.3));
      ctx.setLineDash([]);
      this.strokeSegmentLine(ctx, seg, 0);

      // Edge lane dividers (white, dashed)
      ctx.strokeStyle = LANE_EDGE_COLOR;
      ctx.lineWidth = Math.max(1, this.wLen(0.2));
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
      ctx.moveTo(this.wx(seg.ax), this.wz(seg.az + perpOffset));
      ctx.lineTo(this.wx(seg.bx), this.wz(seg.bz + perpOffset));
    } else {
      ctx.moveTo(this.wx(seg.ax - perpOffset), this.wz(seg.az));
      ctx.lineTo(this.wx(seg.bx - perpOffset), this.wz(seg.bz));
    }
    ctx.stroke();
  }

  private drawStores(ctx: CanvasRenderingContext2D): void {
    const size = 12;
    for (const store of STORES) {
      this.drawRect(ctx, store.x, store.z, size, size, store.color);
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, x: number, z: number, type: string): void {
    const { color, icon } = obstacleAppearance(type);
    const { dpr } = this;
    const r = 9 * dpr;
    const px = this.wx(x);
    const pz = this.wz(z);
    const badgeY = pz - 12 * dpr;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25 * dpr;
    ctx.beginPath();
    ctx.moveTo(px, badgeY + r);
    ctx.lineTo(px, pz);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, pz, 1.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, badgeY, r, 0, Math.PI * 2);
    ctx.fillStyle = '#101820';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `${12 * dpr}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, px, badgeY);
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
    const width = this.wLen(horizontal ? SEGMENT_LENGTH : 2 * half);
    const height = this.wLen(horizontal ? 2 * half : SEGMENT_LENGTH);

    ctx.fillStyle = 'rgba(116, 221, 197, .32)';
    ctx.fillRect(left, top, width, height);
    ctx.strokeStyle = '#9af1dc';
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
    ctx.fillStyle = 'rgba(116, 221, 197, .55)';
    ctx.fill();
    ctx.restore();
  }

  /** The stretch of road that the admin is dragging, with its length in metres. */
  private drawSpan(ctx: CanvasRenderingContext2D, span: DragSpan, color: string): void {
    this.drawStretch(ctx, span.segment, span.lane, span.from, span.to, color, 0.7);
    const metres = Math.min(MAX_DRAW_LENGTH_M, Math.abs(span.to - span.from) * SEGMENT_LENGTH);
    if (metres < MIN_DRAG_M) return;
    const mid = segmentToWorld(span.segment, span.lane, (span.from + span.to) / 2);
    ctx.save();
    ctx.font = `bold ${11 * this.dpr}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const text = `${Math.round(metres)} m`;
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
    ctx.lineWidth = this.wLen(lane === 0 ? ROAD_WIDTH : LANE_WIDTH * 0.9);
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
    ctx.arc(this.wx(x), this.wz(z), this.wLen(8), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawName(ctx: CanvasRenderingContext2D, x: number, z: number, name: string, emphasis: boolean): void {
    ctx.save();
    ctx.font = `${emphasis ? 'bold ' : ''}${(emphasis ? 12 : 10) * this.dpr}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const px = this.wx(x) + this.wLen(5.5);
    const pz = this.wz(z) - this.wLen(5.5);
    const w = ctx.measureText(name).width + 8 * this.dpr;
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
    ctx.arc(this.wx(x), this.wz(z), this.wLen(radius), 0, Math.PI * 2);
    ctx.fill();
  }

  private drawDiamond(ctx: CanvasRenderingContext2D, x: number, z: number, size: number, color: string): void {
    const r = this.wLen(size / 2);
    const px = this.wx(x);
    const pz = this.wz(z);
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
    ctx.fillRect(this.wx(x) - this.wLen(w / 2), this.wz(z) - this.wLen(h / 2), this.wLen(w), this.wLen(h));
  }

  private drawX(ctx: CanvasRenderingContext2D, x: number, z: number, size: number, color: string): void {
    const r = this.wLen(size / 2);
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
