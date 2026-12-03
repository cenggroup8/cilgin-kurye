// Map manager orchestrator (M5-3).
// Wires the canvas, renderer, toolbar and connection together.

import type { AdminConnection } from '../comm/connection.ts';
import type { AdminCommand, AdminState } from '../comm/protocol.ts';
import type { QuakeCue } from '../ui/quakePreview.ts';
import { segmentToWorld } from './city.ts';
import { hitTest } from './hit-test.ts';
import { MapRenderer } from './renderer.ts';
import { createToolbar, type ToolbarHandle } from './toolbar.ts';
import type { HitResult, ToolType } from './types.ts';

const LENS_SIZE = 208;
const LENS_ZOOM = 4;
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
  const loupe = document.createElement('div');
  loupe.className = 'map-loupe';
  loupe.style.width = loupe.style.height = `${LENS_SIZE}px`;
  loupe.setAttribute('aria-hidden', 'true');
  loupe.hidden = true;
  const lens = document.createElement('canvas');
  lens.className = 'map-lens';
  const lensLabel = document.createElement('span');
  lensLabel.className = 'map-lens-label';
  lensLabel.hidden = true;
  const lensContext = lens.getContext('2d');
  loupe.append(lens, lensLabel);
  stage.append(canvas, quakeBadge);
  container.append(stage);
  document.body.append(loupe);

  const renderer = new MapRenderer(canvas);
  const toolbar: ToolbarHandle = createToolbar({
    onToolChange: () => { /* hover will update on next draw */ },
    onDensityChange: (value) => connection.command({ name: 'param_set', args: { name: TRAFFIC_PARAM, value } }),
  });

  container.prepend(toolbar.element);

  // ── State ───────────────────────────────────────────────────────
  let latestState: AdminState | null = null;
  let quakeZone: number | undefined;
  let hoverHit: HitResult | null = null;
  let pointer: { x: number; y: number } | null = null;
  let lensFrame = 0;

  // ── Connection subscription ─────────────────────────────────────
  const unsub = connection.subscribe((event) => {
    if (event.t === 'snapshot' || event.t === 'state') {
      latestState = event.state;
      toolbar.setPlayerList(event.state.players);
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

  // ── 10 FPS draw loop ───────────────────────────────────────────
  function draw(): void {
    paintLens();
    renderer.draw(latestState, hoverHit, quakeZone);
  }
  const drawInterval = setInterval(draw, 100);

  // ── Resize handling ─────────────────────────────────────────────
  const resizeObserver = new ResizeObserver(() => {
    renderer.resize();
    draw();
  });
  resizeObserver.observe(canvas);

  function paintLens(): void {
    if (!pointer) return;
    if (document.elementFromPoint(pointer.x, pointer.y) !== canvas || !canvas.width || !canvas.height) {
      clearHover();
      return;
    }
    const point = renderer.canvasToWorld(pointer.x, pointer.y);
    const hit = hitTest(point.x, point.z);
    hoverHit = hit && toolbar.getActiveTool().kind === 'close_road' ? { ...hit, lane: 0 } : hit;
    stage.classList.toggle('has-road', hoverHit !== null);
    loupe.classList.toggle('has-road', hoverHit !== null);
    if (!lensContext) return;

    const backingSize = Math.round(LENS_SIZE * (window.devicePixelRatio || 1));
    if (lens.width !== backingSize || lens.height !== backingSize) lens.width = lens.height = backingSize;
    renderer.drawMagnified(lensContext, point, LENS_ZOOM, latestState, hoverHit, quakeZone);
    if (hoverHit) {
      const part = hoverHit.lane === 0 ? 'Tüm yol' : `Şerit ${hoverHit.lane}`;
      const label = `Yol ${hoverHit.segment} · ${part}`;
      if (lensLabel.textContent !== label) lensLabel.textContent = label;
    }
    lensLabel.hidden = hoverHit === null;
    loupe.style.transform = `translate(${pointer.x}px, ${pointer.y}px) translate(-50%, -50%)`;
    loupe.hidden = false;
  }

  function clearHover(): void {
    if (hoverHit) renderer.draw(latestState, null, quakeZone);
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
    pointer = { x: e.clientX, y: e.clientY };
    if (lensFrame) return;
    lensFrame = requestAnimationFrame(() => {
      lensFrame = 0;
      const previous = hoverHit;
      paintLens();
      if (pointer && (hoverHit?.segment !== previous?.segment || hoverHit?.lane !== previous?.lane)) {
        renderer.draw(latestState, hoverHit, quakeZone);
      }
    });
  });
  canvas.addEventListener('pointerleave', clearHover);
  canvas.addEventListener('pointercancel', clearHover);
  window.addEventListener('blur', clearHover);

  canvas.addEventListener('click', (e) => {
    const { x, z } = renderer.canvasToWorld(e.clientX, e.clientY);
    const hit = hitTest(x, z);
    if (!hit) return;

    const tool = toolbar.getActiveTool();
    const cmd = buildCommand(hit, tool, latestState, toolbar);
    if (cmd) {
      connection.command(cmd);
    }
  });

  // ── Cleanup ─────────────────────────────────────────────────────
  return {
    showQuake(cue): void {
      quakeZone = cue?.zone;
      quakeBadge.textContent = cue ? `Deprem · ${cue.label}` : '';
      quakeBadge.hidden = !cue;
      draw();
    },
    destroy(): void {
      clearInterval(drawInterval);
      resizeObserver.disconnect();
      clearHover();
      loupe.remove();
      window.removeEventListener('blur', clearHover);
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
