// Map manager orchestrator (M5-3).
// Wires the canvas, renderer, toolbar and connection together.

import type { AdminConnection } from '../comm/connection.ts';
import type { AdminCommand, AdminState } from '../comm/protocol.ts';
import type { QuakeCue } from '../ui/quakePreview.ts';
import { dragPreview, hitTest, posOnSegment, spanOf } from './hit-test.ts';
import { mapError, nearestPlayer, roadName } from './map-model.ts';
import { obstacleAppearance } from './obstacle-appearance.ts';
import { MapRenderer } from './renderer.ts';
import { roster } from '../ui/roster.ts';
import { createToolbar, type ToolbarHandle } from './toolbar.ts';
import type { DragSpan, HitResult, ToolType } from './types.ts';

const TRAFFIC_PARAM = 'physics.npc_count';

export function initMapManager(
  container: HTMLElement,
  connection: AdminConnection,
): { destroy(): void; showQuake(cue: QuakeCue | null): void } {
  // ── DOM setup ───────────────────────────────────────────────────
  container.innerHTML = '';

  const stage = document.createElement('div');
  stage.className = 'map-stage';
  const canvas = document.createElement('canvas');
  canvas.className = 'map-canvas';
  const quakeBadge = document.createElement('span');
  quakeBadge.className = 'map-quake-badge';
  quakeBadge.setAttribute('role', 'status');
  quakeBadge.hidden = true;
  const lens = document.createElement('canvas');
  const lensContext = lens.getContext('2d');
  const loupe = document.createElement('div');
  loupe.className = 'map-loupe';
  loupe.setAttribute('aria-hidden', 'true');
  loupe.hidden = true;
  const lensLabel = document.createElement('span');
  lensLabel.className = 'map-lens-label';
  const view = document.createElement('div');
  view.className = 'map-lens';
  view.append(lens);
  loupe.append(view, lensLabel);
  stage.append(canvas, quakeBadge);
  container.append(stage);
  document.body.append(loupe);

  const renderer = new MapRenderer(canvas);
  const toolbar: ToolbarHandle = createToolbar({
    onToolChange: cancelDrag,
    onDensityChange: (value) => connection.command({ name: 'param_set', args: { name: TRAFFIC_PARAM, value } }),
  });

  container.prepend(toolbar.element);

  // ── State ───────────────────────────────────────────────────────
  let latestState: AdminState | null = null;
  let quakeZone: number | undefined;
  let hoverHit: HitResult | null = null;
  let pointer: { x: number; y: number } | null = null;
  let lensFrame = 0;
  /** The press of a brush that is still held: where it began on the road, and where the mouse is now. */
  let drag: DragSpan | null = null;
  /** After a drag ended, the click that follows the mouse button going up is not a new click. */
  let swallowClick = false;
  let dragId: number | null = null;

  // ── Connection subscription ─────────────────────────────────────
  const unsub = connection.subscribe((event) => {
    if (event.t === 'snapshot' || event.t === 'state') {
      latestState = event.state;
      dirty = true;
      // Only the places that are taken: the empty ones of the server have no name.
      toolbar.setPlayerList(roster(event.state));
    }
    if (event.t === 'snapshot' || event.t === 'params') {
      const params = event.t === 'snapshot' ? event.params : event.list;
      toolbar.setDensityParam(params.find((p) => p.name === TRAFFIC_PARAM));
    } else if (event.t === 'param' && event.name === TRAFFIC_PARAM) {
      toolbar.setDensityValue(event.value);
    } else if (event.t === 'connection') {
      toolbar.setConnected(event.status === 'connected');
    }
  });

  // ── Drawing ─────────────────────────────────────────────────────
  // State updates run at 10 Hz. Pointer changes share one animation frame for both canvases.
  let dirty = true;
  const onScreen = () => canvas.isConnected && !canvas.closest('[hidden]') && !document.hidden;
  function draw(): void {
    const tool = toolbar.getActiveTool();
    renderer.setOverlay({
      tool: tool.kind,
      span: drag,
      spanColor: tool.kind === 'brush' ? obstacleAppearance(tool.obstacle).color : '#9af1dc',
      players: new Map(roster(latestState ?? undefined).map((p) => [p.id, p.name])),
    });
    renderer.draw(latestState, drag ? null : hoverHit, quakeZone);
    paintLens();
  }
  const drawInterval = setInterval(() => {
    if (lensFrame || !dirty || !onScreen()) return;
    dirty = false;
    draw();
  }, 100);
  document.addEventListener('visibilitychange', cancelDrag);

  // ── Resize handling ─────────────────────────────────────────────
  const resizeObserver = new ResizeObserver(() => {
    renderer.resize();
    dirty = true;
  });
  resizeObserver.observe(canvas);

  function paintLens(): void {
    const target = drag ?? hoverHit;
    if (!pointer || !target) {
      loupe.hidden = true;
      stage.classList.remove('magnifying');
      return;
    }
    const preview = 'pos' in target
      ? { point: { x: target.worldX, z: target.worldZ }, length: undefined }
      : dragPreview(target);
    const { length } = preview;
    const label = `${roadName(target.segment, target.lane)}${length ? ` · ${length.toLocaleString('tr-TR')} m` : ''}`;
    if (lensLabel.textContent !== label) lensLabel.textContent = label;
    const tool = toolbar.getActiveTool();
    view.hidden = !lensContext || tool.kind !== 'brush';
    loupe.hidden = false;
    stage.classList.toggle('magnifying', !view.hidden);
    const { x, y } = pointer;
    const width = lensLabel.offsetWidth;
    const height = lensLabel.offsetHeight;
    const clamp = (p: number, size: number, limit: number) => Math.max(6, Math.min(p, limit - size - 6));
    let left = x;
    let top = y;
    if (!view.hidden && lensContext) {
      const size = Math.round(view.clientWidth * (window.devicePixelRatio || 1));
      if (lens.width !== size) lens.width = lens.height = size;
      // Keep the reticle under the pointer. Only the map inside snaps to the lane during a drag.
      renderer.drawMagnified(lensContext, preview.point, renderer.lensZoom(), latestState, drag ? null : hoverHit, quakeZone);
      left = clamp(x - width / 2, width, window.innerWidth);
      top = y + view.offsetHeight / 2 + 14;
      if (top + height + 6 > window.innerHeight) top = y - (top - y) - height;
    } else {
      // The name stands next to its own road, not next to the mouse: there it lies on another road.
      const road = renderer.roadOnPage(target.segment);
      const map = canvas.getBoundingClientRect();
      if (road && road.width >= road.height) {
        left = clamp(road.x + road.width / 2 - width / 2, width, window.innerWidth);
        top = road.y - height - 6 < map.top ? road.bottom + 6 : road.y - height - 6;
      } else if (road) {
        left = road.right + 6 + width > map.right ? road.x - width - 6 : road.right + 6;
        top = road.y + road.height / 2 - height / 2;
      }
    }
    loupe.style.transform = `translate(${x}px, ${y}px)`;
    lensLabel.style.transform = `translate(${left - x}px, ${top - y}px)`;
  }

  function scheduleDraw(): void {
    if (lensFrame) return;
    lensFrame = requestAnimationFrame(() => {
      lensFrame = 0;
      if (!onScreen()) return;
      dirty = false;
      draw();
    });
  }

  function clearHover(): void {
    hoverHit = null;
    pointer = null;
    loupe.hidden = true;
    stage.classList.remove('has-road', 'magnifying');
    cancelAnimationFrame(lensFrame);
    lensFrame = 0;
    dirty = true;
  }

  function track(e: PointerEvent): void {
    pointer = { x: e.clientX, y: e.clientY };
    const point = renderer.canvasToWorld(pointer.x, pointer.y);
    if (drag) {
      drag.to = posOnSegment(drag.segment, point.x, point.z);
    } else {
      const hit = targetAt(point.x, point.z);
      if (!hit && !hoverHit && loupe.hidden) return;
      hoverHit = hit;
    }
    stage.classList.toggle('has-road', !!(drag || hoverHit));
    scheduleDraw();
  }

  canvas.addEventListener('pointermove', (e) => {
    if (drag ? e.pointerId !== dragId : e.pointerType !== 'mouse') return;
    track(e);
  });
  /** A brush that can be dragged: not the traffic jam, which is always the whole road. */
  const draggable = (tool: ReturnType<ToolbarHandle['getActiveTool']>) => tool.kind === 'brush' && tool.obstacle !== 'heavy_traffic';

  /** The road under a point, for the tool in hand. A closed road and a traffic jam are always the whole road. */
  function targetAt(x: number, z: number): HitResult | null {
    const hit = hitTest(x, z);
    const tool = toolbar.getActiveTool();
    const whole = tool.kind === 'close_road' || (tool.kind === 'brush' && !draggable(tool));
    return hit && whole ? { ...hit, lane: 0 } : hit;
  }

  function cancelDrag(): void {
    const id = dragId;
    drag = null;
    dragId = null;
    clearHover();
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (drag || e.button !== 0) return;
    swallowClick = false;
    if (e.pointerType === 'touch' || !draggable(toolbar.getActiveTool())) return;
    const point = renderer.canvasToWorld(e.clientX, e.clientY);
    const hit = hitTest(point.x, point.z);
    if (!hit) return;
    // A cancelled brush must not fall through to the click handler either.
    swallowClick = true;
    dragId = e.pointerId;
    drag = { segment: hit.segment, lane: hit.lane, from: hit.pos, to: hit.pos };
    canvas.setPointerCapture(e.pointerId);
    track(e);
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== dragId || e.button !== 0) return;
    track(e); // The release can be ahead of the last pointermove.
    const span = drag;
    cancelDrag();
    const tool = toolbar.getActiveTool();
    if (tool.kind !== 'brush') return;
    void send({
      name: 'obstacle_add',
      args: { type: tool.obstacle, segment: span.segment, lane: span.lane, ...spanOf(span.from, span.to) },
    }, `${obstacleAppearance(tool.obstacle).label} eklendi`);
  });

  const cancelPointer = (e: PointerEvent) => {
    if (e.pointerId === dragId) cancelDrag();
  };
  canvas.addEventListener('pointercancel', cancelPointer);
  canvas.addEventListener('lostpointercapture', cancelPointer);
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (drag) {
      cancelDrag();
      toolbar.setStatus('Engel iptal edildi.', 'info');
    } else toolbar.dropTool();
  };
  // A click outside the map and its tools puts the tool away. The press must begin outside too: a drag of a
  // slider or along a road can end anywhere. A click and not a press, so a finger can scroll to the map.
  const isMapPart = (target: EventTarget | null) => target instanceof Node && stage.contains(target)
    || target instanceof Element && toolbar.element.contains(target) && !!target.closest('button, select, input, label');
  let pressedOutside = false;
  const press = (e: PointerEvent) => { pressedOutside = !isMapPart(e.target); };
  const clickOutside = (e: MouseEvent) => {
    if (pressedOutside && !isMapPart(e.target)) toolbar.dropTool();
    pressedOutside = false;
  };
  document.addEventListener('pointerdown', press, true);
  document.addEventListener('click', clickOutside, true);
  window.addEventListener('keydown', escape);
  canvas.addEventListener('pointerleave', () => { if (!drag) clearHover(); });
  window.addEventListener('blur', cancelDrag);
  window.addEventListener('scroll', cancelDrag, { passive: true });
  window.addEventListener('hashchange', cancelDrag);

  /** Sends a command and tells the admin what came of it, in the line under the tools. */
  async function send(command: AdminCommand, done: string): Promise<void> {
    const result = await connection.command(command);
    toolbar.setStatus(result.ok ? done : mapError(result.error), result.ok ? 'ok' : 'error');
  }

  canvas.addEventListener('click', (e) => {
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    const { x, z } = renderer.canvasToWorld(e.clientX, e.clientY);
    const tool = toolbar.getActiveTool();

    if (tool.kind === 'obstacle_ahead') {
      // Click a player on the map: the obstacle goes in front of that one. Elsewhere on a road: the player of the list.
      const names = new Map(roster(latestState ?? undefined).map((p) => [p.id, p.name]));
      const near = nearestPlayer(latestState, names, x, z, 15, renderer.screenDistance);
      const player = near ?? (hitTest(x, z) ? toolbar.getSelectedPlayer() : null);
      if (player === null) {
        toolbar.setStatus('Bir oyuncunun üzerine tıklayın (haritada renkli daire).', 'error');
        return;
      }
      toolbar.selectPlayer(player);
      void send({ name: 'obstacle_ahead', args: { player, type: tool.obstacle } },
        `${names.get(player) ?? `Oyuncu ${player + 1}`}: önüne ${obstacleAppearance(tool.obstacle).label.toLowerCase()} konuldu`);
      return;
    }

    if (tool.kind === 'eraser') {
      const obstacle = renderer.obstacleAt(x, z, latestState?.obstacles ?? []);
      if (obstacle) void send({ name: 'obstacle_remove', args: { id: obstacle.id } }, 'Engel silindi');
      else toolbar.setStatus('Yakında silinecek engel yok.', 'error');
      return;
    }
    const hit = targetAt(x, z);
    if (!hit) return;
    const cmd = buildCommand(hit, tool, toolbar);
    if (cmd) void send(cmd, tool.kind === 'close_road' ? 'Yol kapatıldı' : `${tool.kind === 'brush' ? obstacleAppearance(tool.obstacle).label : 'Engel'} eklendi`);
  });

  // ── Cleanup ─────────────────────────────────────────────────────
  return {
    showQuake(cue): void {
      quakeZone = cue?.zone;
      quakeBadge.textContent = cue ? `Deprem · ${cue.label}` : '';
      quakeBadge.hidden = !cue;
      dirty = true;
    },
    destroy(): void {
      clearInterval(drawInterval);
      resizeObserver.disconnect();
      cancelDrag();
      loupe.remove();
      window.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('click', clickOutside, true);
      document.removeEventListener('visibilitychange', cancelDrag);
      window.removeEventListener('blur', cancelDrag);
      window.removeEventListener('scroll', cancelDrag);
      window.removeEventListener('hashchange', cancelDrag);
      unsub();
      container.innerHTML = '';
    },
  };
}

function buildCommand(
  hit: HitResult,
  tool: Exclude<ToolType, { kind: 'eraser' }>,
  toolbar: ToolbarHandle,
): AdminCommand | null {
  switch (tool.kind) {
    case 'brush':
      return {
        name: 'obstacle_add',
        args: { type: tool.obstacle, segment: hit.segment, lane: hit.lane, pos: hit.pos },
      };

    case 'close_road':
      return { name: 'road_close', args: { segment: hit.segment } };

    case 'obstacle_ahead': {
      const player = toolbar.getSelectedPlayer();
      if (player === null) return null;
      return { name: 'obstacle_ahead', args: { player, type: tool.obstacle } };
    }

    case 'none':
      return null;
  }
}
