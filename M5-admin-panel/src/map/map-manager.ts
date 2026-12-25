// Map manager orchestrator (M5-3).
// Wires the canvas, renderer, toolbar and connection together.

import type { AdminConnection } from '../comm/connection.ts';
import type { AdminCommand, AdminState } from '../comm/protocol.ts';
import type { QuakeCue } from '../ui/quakePreview.ts';
import { segmentToWorld } from './city.ts';
import { hitTest, posOnSegment, spanOf } from './hit-test.ts';
import { mapError, nearestPlayer } from './map-model.ts';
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
  // A small label next to the mouse names the road under it. The map itself does not zoom.
  const loupe = document.createElement('div');
  loupe.className = 'map-loupe';
  loupe.setAttribute('aria-hidden', 'true');
  loupe.hidden = true;
  const lensLabel = document.createElement('span');
  lensLabel.className = 'map-lens-label';
  loupe.append(lensLabel);
  stage.append(canvas, quakeBadge);
  container.append(stage);
  document.body.append(loupe);

  const renderer = new MapRenderer(canvas);
  const toolbar: ToolbarHandle = createToolbar({
    onToolChange: () => { cancelDrag(); dirty = true; },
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
  // The map is drawn when something changed (a state comes 10 times per second, so that is the
  // top rate) and only while it can be seen: not on another page, not in a hidden tab.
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
  }
  const drawInterval = setInterval(() => {
    if (!dirty || !onScreen()) return;
    dirty = false;
    draw();
  }, 100);
  document.addEventListener('visibilitychange', () => { dirty = true; });

  // ── Resize handling ─────────────────────────────────────────────
  const resizeObserver = new ResizeObserver(() => {
    renderer.resize();
    dirty = true;
  });
  resizeObserver.observe(canvas);

  /** The road under the mouse. Called when the mouse moves, never from the timer. */
  function paintLens(): void {
    if (!pointer) return;
    if (!canvas.width || !canvas.height) {
      clearHover();
      return;
    }
    const point = renderer.canvasToWorld(pointer.x, pointer.y);
    const hit = hitTest(point.x, point.z);
    hoverHit = hit && toolbar.getActiveTool().kind === 'close_road' ? { ...hit, lane: 0 } : hit;
    stage.classList.toggle('has-road', hoverHit !== null);
    loupe.classList.toggle('has-road', hoverHit !== null);
    if (hoverHit) {
      const part = hoverHit.lane === 0 ? 'Tüm yol' : `Şerit ${hoverHit.lane}`;
      const label = `Yol ${hoverHit.segment} · ${part}`;
      if (lensLabel.textContent !== label) lensLabel.textContent = label;
    }
    loupe.style.transform = `translate(${pointer.x + 14}px, ${pointer.y + 16}px)`;
    loupe.hidden = hoverHit === null;
  }

  function clearHover(): void {
    if (hoverHit) {
      hoverHit = null;
      draw();
    }
    hoverHit = null;
    pointer = null;
    loupe.hidden = true;
    stage.classList.remove('has-road');
    cancelAnimationFrame(lensFrame);
    lensFrame = 0;
  }

  // Refresh the main map on target changes so the old lane never stays highlighted.
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (drag) {
      loupe.hidden = true; // the stretch itself is the feedback while the button is down
      return;
    }
    pointer = { x: e.clientX, y: e.clientY };
    if (lensFrame) return;
    lensFrame = requestAnimationFrame(() => {
      lensFrame = 0;
      const previous = hoverHit;
      paintLens();
      if (pointer && (hoverHit?.segment !== previous?.segment || hoverHit?.lane !== previous?.lane)) {
        draw();
      }
    });
  });
  /** A brush that can be dragged: not the traffic jam, which is always the whole road. */
  const draggable = (tool: ReturnType<ToolbarHandle['getActiveTool']>) => tool.kind === 'brush' && tool.obstacle !== 'heavy_traffic';

  function cancelDrag(): void {
    if (!drag) return;
    drag = null;
    dirty = true;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType === 'touch') return; // touch keeps scrolling the page; a tap is a click
    const tool = toolbar.getActiveTool();
    if (!draggable(tool)) return;
    const point = renderer.canvasToWorld(e.clientX, e.clientY);
    const hit = hitTest(point.x, point.z);
    if (!hit) return;
    drag = { segment: hit.segment, lane: hit.lane, from: hit.pos, to: hit.pos };
    loupe.hidden = true;
    canvas.setPointerCapture(e.pointerId);
    dirty = true;
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerType === 'touch') return;
    const point = renderer.canvasToWorld(e.clientX, e.clientY);
    const to = posOnSegment(drag.segment, point.x, point.z);
    if (to !== drag.to) {
      drag = { ...drag, to };
      dirty = true;
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    const span = drag;
    if (!span || e.button !== 0) return;
    drag = null;
    dirty = true;
    swallowClick = true; // the click event that follows must not add a second obstacle
    setTimeout(() => { swallowClick = false; }, 50);
    const tool = toolbar.getActiveTool();
    if (tool.kind !== 'brush') return;
    void send({
      name: 'obstacle_add',
      args: { type: tool.obstacle, segment: span.segment, lane: span.lane, ...spanOf(span.from, span.to) },
    }, `${obstacleAppearance(tool.obstacle).label} eklendi`);
  });

  canvas.addEventListener('pointercancel', cancelDrag);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) {
      cancelDrag();
      toolbar.setStatus('Engel iptal edildi.', 'info');
    }
  });
  canvas.addEventListener('pointerleave', clearHover);
  canvas.addEventListener('pointercancel', clearHover);
  window.addEventListener('blur', clearHover);
  // The page moves under a mouse that does not: the road it showed is not under it any more.
  window.addEventListener('scroll', clearHover, { passive: true });
  // Another page opened with the keyboard or the back button: the mouse never left the map.
  window.addEventListener('hashchange', clearHover);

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
      const near = nearestPlayer(latestState, names, x, z);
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

    const hit = hitTest(x, z);
    if (!hit) return;
    const cmd = buildCommand(hit, tool, latestState, toolbar);
    if (cmd) void send(cmd, tool.kind === 'eraser' ? 'Engel silindi' : tool.kind === 'close_road' ? 'Yol kapatıldı' : `${tool.kind === 'brush' ? obstacleAppearance(tool.obstacle).label : 'Engel'} eklendi`);
    else if (tool.kind === 'eraser') toolbar.setStatus('Yakında silinecek engel yok.', 'error');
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
      clearHover();
      loupe.remove();
      window.removeEventListener('blur', clearHover);
      window.removeEventListener('scroll', clearHover);
      window.removeEventListener('hashchange', clearHover);
      unsub();
      container.innerHTML = '';
    },
  };
}

function buildCommand(
  hit: HitResult,
  tool: ToolType,
  state: AdminState | null,
  toolbar: ToolbarHandle,
): AdminCommand | null {
  switch (tool.kind) {
    case 'brush':
      return {
        name: 'obstacle_add',
        args: { type: tool.obstacle, segment: hit.segment, lane: hit.lane, pos: hit.pos },
      };

    case 'eraser': {
      if (!state) return null;
      const target = findNearestObstacle(hit, state.obstacles);
      return target ? { name: 'obstacle_remove', args: { id: target.id } } : null;
    }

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

function findNearestObstacle(
  hit: HitResult,
  obstacles: AdminState['obstacles'],
): { id: number } | null {
  let best: { id: number } | null = null;
  let bestDist = Infinity;

  for (const obs of obstacles) {
    const { x, z } = segmentToWorld(obs.segment, obs.lane, obs.pos);
    const dx = x - hit.worldX;
    const dz = z - hit.worldZ;
    const dist = dx * dx + dz * dz;
    if (dist < bestDist) {
      bestDist = dist;
      best = obs;
    }
  }
  // Only match if reasonably close (within 15 metres).
  return bestDist < 15 * 15 ? best : null;
}
