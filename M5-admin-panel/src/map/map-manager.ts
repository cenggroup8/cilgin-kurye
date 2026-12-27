// Map manager orchestrator (M5-3).
// Wires the canvas, renderer, toolbar and connection together.

import type { AdminConnection } from '../comm/connection.ts';
import type { AdminCommand, AdminState } from '../comm/protocol.ts';
import type { QuakeCue } from '../ui/quakePreview.ts';
import { dragPreview, hitTest, junctionAt, posOnSegment } from './hit-test.ts';
import { mapError, nearestPlayer, roadName } from './map-model.ts';
import { obstacleAppearance } from './obstacle-appearance.ts';
import { MapRenderer } from './renderer.ts';
import { playerColors, roster } from '../ui/roster.ts';
import { createToolbar, type ToolbarHandle } from './toolbar.ts';
import type { DragSpan, HitResult, ObstacleType, ToolType } from './types.ts';

const TRAFFIC_PARAM = 'physics.npc_count';
/** A second press this soon and this near is a double click: the obstacle takes the whole road. */
const DOUBLE_CLICK_MS = 300;
const DOUBLE_CLICK_PX = 12;
/** How slowly the lens follows its size (time constant). */
const LENS_EASE_MS = 70;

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
  let pointer: { x: number; y: number; worldX: number; worldZ: number; inside: boolean } | null = null;
  let lensFrame = 0;
  /** How far the lens is open now, 0–1. It eases to 1 on a road and to 0 beside it. */
  let lensOpen = 0;
  let lensTime = 0;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** The press of a brush that is still held: where it began on the road, and where the mouse is now. */
  let drag: DragSpan | null = null;
  /** After a drag ended, the click that follows the mouse button going up is not a new click. */
  let swallowClick = false;
  let dragId: number | null = null;
  /** The junction the last press began on. */
  let pressed: number | undefined;
  /** A click on one lane that waits a moment, because it can be the first half of a double click. */
  let waiting: { x: number; y: number; timer: ReturnType<typeof setTimeout>; place(): void } | null = null;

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
  renderer.loadLogos().then(() => { dirty = true; }, (e) => console.warn('team logos not loaded', e));
  const onScreen = () => canvas.isConnected && !canvas.closest('[hidden]') && !document.hidden;
  function draw(): void {
    const tool = toolbar.getActiveTool();
    const inGame = roster(latestState ?? undefined);
    renderer.setOverlay({
      tool: tool.kind,
      span: drag,
      spanColor: tool.kind === 'brush' ? obstacleAppearance(tool.obstacle).color : '#9af1dc',
      players: new Map(inGame.map((p) => [p.id, p.name])),
      colors: playerColors(inGame),
      mouse: pointer?.inside && !drag ? { x: pointer.worldX, z: pointer.worldZ } : null,
    });
    renderer.draw(latestState, quakeZone);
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
    const goal = drag || hoverHit ? 1 : 0; // on a road it opens, beside it it closes
    const now = performance.now();
    const step = calm.matches ? 1 : 1 - Math.exp(-Math.min(32, now - lensTime) / LENS_EASE_MS);
    lensTime = now;
    lensOpen += (goal - lensOpen) * step;
    if (Math.abs(goal - lensOpen) < 0.01) lensOpen = goal;
    else scheduleDraw();

    stage.classList.toggle('magnifying', lensOpen > 0.5);
    loupe.hidden = !pointer || lensOpen < 0.03;
    if (!pointer || loupe.hidden) return;
    const preview = drag ? dragPreview(drag) : null;
    const length = preview?.length;
    lensLabel.hidden = !drag; // while the mouse only moves, the lens says enough
    if (drag) {
      const label = `${roadName(drag.segment, drag.lane)}${length ? ` · ${length.toLocaleString('tr-TR')} m` : ''}`;
      if (lensLabel.textContent !== label) lensLabel.textContent = label;
    }
    const { x, y } = pointer;
    const width = lensLabel.offsetWidth;
    const height = lensLabel.offsetHeight;
    const clamp = (p: number, size: number, limit: number) => Math.max(6, Math.min(p, limit - size - 6));
    let left = x;
    let top = y;
    if (lensContext) {
      const size = Math.round(view.clientWidth * (window.devicePixelRatio || 1));
      if (lens.width !== size) lens.width = lens.height = size;
      // It grows out of the map: the picture inside starts as large as the map around it.
      const zoom = (1 + (renderer.lensZoom() - 1) * lensOpen) / lensOpen;
      view.style.transform = `translate(-50%, -50%) scale(${lensOpen})`;
      // Keep the reticle under the pointer. Only the map inside snaps to the lane during a drag.
      const point = preview?.point ?? { x: pointer.worldX, z: pointer.worldZ };
      renderer.drawMagnified(lensContext, point, zoom, latestState, drag ? null : hoverHit, quakeZone);
      left = clamp(x - width / 2, width, window.innerWidth);
      top = y + view.offsetHeight / 2 * lensOpen + 14;
      if (top + height + 6 > window.innerHeight) top = y - (top - y) - height;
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
    lensOpen = 0;
    loupe.hidden = true;
    stage.classList.remove('has-road', 'magnifying');
    cancelAnimationFrame(lensFrame);
    lensFrame = 0;
    dirty = true;
  }

  function track(e: PointerEvent): void {
    const point = renderer.canvasToWorld(e.clientX, e.clientY);
    pointer = { x: e.clientX, y: e.clientY, worldX: point.x, worldZ: point.z, inside: true };
    if (drag) {
      drag.to = posOnSegment(drag.segment, point.x, point.z);
    } else {
      hoverHit = placesOnRoad(toolbar.getActiveTool()) ? targetAt(point.x, point.z) : null;
    }
    stage.classList.toggle('has-road', !!(drag || hoverHit));
    scheduleDraw();
  }

  canvas.addEventListener('pointermove', (e) => {
    if (drag ? e.pointerId !== dragId : e.pointerType !== 'mouse') return;
    track(e);
  });
  function targetAtEvent(e: MouseEvent): HitResult | null {
    const { x, z } = renderer.canvasToWorld(e.clientX, e.clientY);
    return targetAt(x, z);
  }

  /** A brush that can be dragged: not the traffic jam, which is always the whole road. */
  const draggable = (tool: ReturnType<ToolbarHandle['getActiveTool']>) => tool.kind === 'brush' && tool.obstacle !== 'heavy_traffic';

  /** Only these tools choose a road, so only they mark the one under the mouse. */
  const placesOnRoad = (tool: ToolType) => tool.kind === 'brush' || tool.kind === 'close_road';

  /** The road under a point, for the tool in hand. An obstacle can take a whole junction. A closed road and a traffic jam are always the whole road. */
  function targetAt(x: number, z: number): HitResult | null {
    const hit = hitTest(x, z);
    const tool = toolbar.getActiveTool();
    const junction = tool.kind === 'brush' ? junctionAt(x, z) : null;
    if (junction) return junction;
    const whole = tool.kind === 'close_road' || (tool.kind === 'brush' && !draggable(tool));
    return hit && whole ? { ...hit, lane: 0 } : hit;
  }

  function endDrag(): void {
    const id = dragId;
    drag = null;
    dragId = null;
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  function cancelDrag(): void {
    endDrag();
    clearHover();
  }

  /** Whether this press is the second one of a double click. The first one is then dropped, otherwise it is placed now. */
  function isSecondClick(e: MouseEvent): boolean {
    if (!waiting) return false;
    const { x, y, timer, place } = waiting;
    clearTimeout(timer);
    waiting = null;
    if (Math.hypot(e.clientX - x, e.clientY - y) <= DOUBLE_CLICK_PX) return true;
    place();
    return false;
  }

  /** Puts the obstacle of the brush on a stretch. A click on one lane waits: a second one makes it the whole road. */
  function placeSpan(e: MouseEvent, span: DragSpan, obstacle: ObstacleType): void {
    const { pos, length } = dragPreview(span);
    const args = { type: obstacle, segment: span.segment, lane: span.lane, pos, ...(length !== undefined && { length }) };
    const done = `${obstacleAppearance(obstacle).label} ${span.lane === 0 ? 'bütün yola ' : ''}eklendi`;
    const place = () => void send({ name: 'obstacle_add', args }, done);
    if (length !== undefined) return place();
    const timer = setTimeout(() => {
      waiting = null;
      place();
    }, DOUBLE_CLICK_MS);
    waiting = { x: e.clientX, y: e.clientY, timer, place };
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (drag || e.button !== 0) return;
    swallowClick = false;
    pressed = targetAtEvent(e)?.node;
    if (pressed !== undefined) return; // a junction has one size: the click places it
    if (e.pointerType === 'touch' || !draggable(toolbar.getActiveTool())) return;
    const point = renderer.canvasToWorld(e.clientX, e.clientY);
    const hit = hitTest(point.x, point.z);
    if (!hit) return;
    // A cancelled brush must not fall through to the click handler either.
    swallowClick = true;
    dragId = e.pointerId;
    drag = { segment: hit.segment, lane: isSecondClick(e) ? 0 : hit.lane, from: hit.pos, to: hit.pos };
    canvas.setPointerCapture(e.pointerId);
    track(e);
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== dragId || e.button !== 0) return;
    track(e); // The release can be ahead of the last pointermove.
    const span = drag;
    endDrag();
    track(e); // The lens stays open for the next one.
    const tool = toolbar.getActiveTool();
    if (tool.kind === 'brush') placeSpan(e, span, tool.obstacle);
  });

  const cancelPointer = (e: PointerEvent) => {
    if (e.pointerId === dragId) cancelDrag();
  };
  canvas.addEventListener('pointercancel', cancelPointer);
  canvas.addEventListener('lostpointercapture', cancelPointer);
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (drag || waiting) {
      clearTimeout(waiting?.timer);
      waiting = null;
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
  canvas.addEventListener('pointerleave', () => {
    if (drag || !pointer) return;
    pointer.inside = false; // the lens closes where it was
    hoverHit = null;
    stage.classList.remove('has-road');
    scheduleDraw();
  });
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
      const near = nearestPlayer(latestState?.players ?? [], names, x, z, 15, renderer.screenDistance);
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
    if (!hit || (tool.kind === 'brush' && hit.node !== pressed)) return; // released on another place than pressed
    if (hit.node === undefined && tool.kind === 'brush' && draggable(tool)) { // a finger: it scrolls, so it does not drag
      const lane = isSecondClick(e) ? 0 : hit.lane;
      placeSpan(e, { segment: hit.segment, lane, from: hit.pos, to: hit.pos }, tool.obstacle);
      return;
    }
    if (e.detail > 1) return; // these take the whole road already: a double click is one click
    const cmd = buildCommand(hit, tool, toolbar);
    if (cmd) void send(cmd, tool.kind === 'close_road' ? 'Yol kapatıldı' : `${tool.kind === 'brush' ? obstacleAppearance(tool.obstacle).label : 'Engel'} ${hit.node === undefined ? '' : 'bütün kavşağa '}eklendi`);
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
