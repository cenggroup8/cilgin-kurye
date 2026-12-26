// Toolbar for the admin map tools (M5-3).

import { createElement, Eraser, OctagonX, UserRoundX, type IconNode } from 'lucide';
import { OBSTACLE_TYPES, type ObstacleType, type ToolType } from './types.ts';
import { OBSTACLE_APPEARANCE } from './obstacle-appearance.ts';
import type { CommandResult, Parameter } from '../comm/protocol.ts';
import { fieldLabel } from '../params/paramModel.ts';

export interface ToolbarCallbacks {
  onToolChange(tool: ToolType): void;
  onDensityChange(value: number): Promise<CommandResult>;
}

export interface ToolbarHandle {
  setPlayerList(players: readonly { id: number; team: number; name?: string }[]): void;
  setDensityParam(param: Parameter | undefined): void;
  setDensityValue(value: number): void;
  setConnected(connected: boolean): void;
  getSelectedPlayer(): number | null;
  /** Selects a player in the list (the admin clicked it on the map). False when it is not in the list. */
  selectPlayer(id: number): boolean;
  /** A line under the tools: what the last click did, or why it did not work. It goes away by itself. */
  setStatus(text: string, tone?: 'ok' | 'error' | 'info'): void;
  getActiveTool(): ToolType;
  /** Puts the tool in hand away. */
  dropTool(): void;
  element: HTMLElement;
}

/** What the tool in hand does, in one line under the buttons. */
export function hintFor(tool: ToolType): string {
  const drop = ' Bırakmak için harita dışına tıklayın ya da Esc’e basın.';
  switch (tool.kind) {
    case 'brush': return (tool.obstacle === 'heavy_traffic'
      ? 'Yola tıklayın: yoğun trafik bütün yolu etkiler. Kavşağa tıklarsanız kavşağın bütün yollarını etkiler.'
      : 'Şeride tıklayın ya da basılı tutup sürükleyerek uzunluğunu belirleyin. Çift tıklarsanız bütün yola, kavşağa tıklarsanız bütün kavşağa konur.') + drop;
    case 'eraser': return 'Silmek istediğiniz engele tıklayın.' + drop;
    case 'close_road': return 'Kapatmak istediğiniz yola tıklayın.' + drop;
    case 'obstacle_ahead': return `Bir oyuncunun üzerine tıklayın: ${OBSTACLE_APPEARANCE[tool.obstacle].label.toLowerCase()} onun önüne konur. Türü değiştirmek için önce bir engel düğmesine basın.${drop}`;
    case 'none': return '';
  }
}

export function createToolbar(callbacks: ToolbarCallbacks): ToolbarHandle {
  let activeTool: ToolType = { kind: 'none' };
  let lastBrushType: ObstacleType = 'road_work';

  const bar = document.createElement('div');
  bar.className = 'map-toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Harita araçları');

  const tools = document.createElement('div');
  tools.className = 'map-tools';
  const settings = document.createElement('div');
  settings.className = 'map-settings';
  const playerTools = document.createElement('div');
  playerTools.className = 'map-player-tools';
  settings.append(playerTools);
  const hint = document.createElement('p');
  hint.className = 'map-hint';
  const status = document.createElement('p');
  status.className = 'map-status';
  status.setAttribute('role', 'status');
  bar.append(tools, settings, hint, status);
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  const buttons: HTMLButtonElement[] = [];

  function setActive(tool: ToolType, selected?: HTMLButtonElement): void {
    activeTool = tool;
    hint.textContent = hintFor(tool);
    for (const btn of buttons) {
      btn.classList.toggle('active', btn === selected);
      btn.setAttribute('aria-pressed', String(btn === selected));
    }
    callbacks.onToolChange(tool);
  }

  function addButton(group: HTMLElement, label: string, icon: IconNode, color: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', 'false');
    btn.append(createElement(icon, { class: 'map-tool-icon', 'aria-hidden': 'true' }), label);
    btn.style.setProperty('--tool-color', color);
    btn.addEventListener('click', onClick);
    buttons.push(btn);
    group.appendChild(btn);
    return btn;
  }

  // ── Brush buttons (4 obstacle types) ──
  for (const type of OBSTACLE_TYPES) {
    const { label, icon, color } = OBSTACLE_APPEARANCE[type];
    const btn = addButton(tools, label, icon, color, () => {
      if (activeTool.kind === 'brush' && activeTool.obstacle === type) {
        setActive({ kind: 'none' });
      } else {
        lastBrushType = type;
        setActive({ kind: 'brush', obstacle: type }, btn);
      }
    });
  }

  // ── Eraser ──
  const eraserBtn = addButton(tools, 'Silgi', Eraser, '#fff4dc', () => {
    if (activeTool.kind === 'eraser') {
      setActive({ kind: 'none' });
    } else {
      setActive({ kind: 'eraser' }, eraserBtn);
    }
  });

  // ── Close road ──
  const closeBtn = addButton(tools, 'Yolu kapat', OctagonX, '#ff5a4f', () => {
    if (activeTool.kind === 'close_road') {
      setActive({ kind: 'none' });
    } else {
      setActive({ kind: 'close_road' }, closeBtn);
    }
  });

  // ── Obstacle ahead ──
  const aheadBtn = addButton(playerTools, 'Oyuncunun önüne', UserRoundX, '#c9a2ff', () => {
    if (activeTool.kind === 'obstacle_ahead') {
      setActive({ kind: 'none' });
    } else {
      setActive({ kind: 'obstacle_ahead', obstacle: lastBrushType }, aheadBtn);
    }
  });

  // ── Player dropdown (for obstacle_ahead) ──
  const playerSelect = document.createElement('select');
  playerSelect.className = 'map-player-select';
  playerSelect.setAttribute('aria-label', 'Oyuncu seç');
  playerTools.appendChild(playerSelect);
  let playerListKey: string | undefined;

  // ── Traffic density slider ──
  const density = document.createElement('div');
  density.className = 'map-density';
  const densityLabel = document.createElement('label');
  densityLabel.htmlFor = 'map-traffic';
  densityLabel.textContent = fieldLabel('physics.npc_count');
  const densityInput = document.createElement('input');
  densityInput.type = 'range';
  densityInput.id = densityLabel.htmlFor;
  const densityOutput = document.createElement('output');
  densityOutput.htmlFor.add(densityInput.id);
  density.append(densityLabel, densityInput, densityOutput);
  settings.appendChild(density);

  let densityParam: Parameter | undefined;
  let connected = false;
  let editing = false;
  let sending = false;
  let densityRequest = 0;

  function showDensity(): void {
    const { valueAsNumber: value } = densityInput;
    const fill = densityParam ? (value - densityParam.min) / (densityParam.max - densityParam.min || 1) : 0;
    densityInput.style.setProperty('--fill', `${fill * 100}%`);
    densityOutput.value = densityParam ? String(value) : '—';
  }

  function syncDensity(): void {
    densityInput.disabled = !densityParam || !connected;
    if (densityParam && !editing && !sending) densityInput.value = String(densityParam.value);
    showDensity();
  }

  densityInput.addEventListener('input', () => {
    editing = true;
    showDensity();
  });
  densityInput.addEventListener('blur', () => {
    editing = false;
    syncDensity();
  });
  densityInput.addEventListener('change', async () => {
    editing = false;
    const param = densityParam;
    const value = densityInput.valueAsNumber;
    if (!param || (!sending && value === param.value)) {
      syncDensity();
      return;
    }
    const request = ++densityRequest;
    sending = true;
    const result = await callbacks.onDensityChange(value);
    if (request !== densityRequest) return;
    if (result.ok && densityParam === param) densityParam = { ...param, value };
    sending = false;
    syncDensity();
  });
  syncDensity();

  return {
    element: bar,
    setConnected(value) {
      connected = value;
      if (!connected) editing = false;
      syncDensity();
    },
    setDensityParam(param) {
      densityParam = param;
      if (param) {
        densityInput.min = String(param.min);
        densityInput.max = String(param.max);
      }
      syncDensity();
    },
    setDensityValue(value) {
      if (!densityParam) return;
      densityParam = { ...densityParam, value };
      syncDensity();
    },
    dropTool(): void {
      if (activeTool.kind !== 'none') setActive({ kind: 'none' });
    },
    getActiveTool(): ToolType {
      return activeTool;
    },
    selectPlayer(id: number): boolean {
      const option = [...playerSelect.options].find((o) => o.value === String(id));
      if (!option) return false;
      playerSelect.value = String(id);
      return true;
    },
    setStatus(text: string, tone: 'ok' | 'error' | 'info' = 'info'): void {
      status.textContent = text;
      status.dataset.tone = tone;
      if (statusTimer) clearTimeout(statusTimer);
      if (text) statusTimer = setTimeout(() => { status.textContent = ''; }, tone === 'error' ? 7000 : 4000);
    },
    getSelectedPlayer(): number | null {
      const v = playerSelect.value;
      return v === '' ? null : Number(v);
    },
    setPlayerList(players: readonly { id: number; team: number; name?: string }[]): void {
      const key = players.map(({ id, team, name }) => `${id}:${team}:${name ?? ''}`).join(',');
      if (key === playerListKey) return;
      playerListKey = key;
      const prev = playerSelect.value;
      playerSelect.replaceChildren();
      if (players.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '—';
        playerSelect.appendChild(opt);
        return;
      }
      for (const p of players) {
        const opt = document.createElement('option');
        opt.value = String(p.id);
        opt.textContent = playerLabel(p);
        playerSelect.appendChild(opt);
      }
      // Restore previous selection if still valid.
      if ([...playerSelect.options].some((o) => o.value === prev)) {
        playerSelect.value = prev;
      }
    },
  };
}

/** The name the player typed; "Oyuncu N" (1-based, as in the other lists) when there is none. */
export function playerLabel(p: { id: number; name?: string }): string {
  const name = p.name?.trim();
  return name ? name : `Oyuncu ${p.id + 1}`;
}
