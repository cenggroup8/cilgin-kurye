// Toolbar for the admin map tools (M5-3).

import { createElement, Eraser, OctagonX, type IconNode } from 'lucide';
import { OBSTACLE_TYPES, type ObstacleType, type ToolType } from './types.ts';
import { OBSTACLE_APPEARANCE } from './obstacle-appearance.ts';
import type { CommandResult, Parameter } from '../comm/protocol.ts';
import { fieldLabel } from '../params/paramModel.ts';
import { createDropdown } from '../ui/dropdown.ts';
import { TEAM_NAMES } from '../ui/format.ts';
import { playerMark } from '../ui/playerMark.ts';
import { playerColors, type RosterPlayer } from '../ui/roster.ts';

export interface ToolbarCallbacks {
  onToolChange(tool: ToolType): void;
  /** An obstacle button was pressed while the switch "Oyuncunun önüne" is on. */
  onObstacleAhead(player: number, obstacle: ObstacleType): void;
  /** The switch or its player changed: the map marks another player, or none. */
  onTargetChange(): void;
  onDensityChange(value: number): Promise<CommandResult>;
}

export interface ToolbarHandle {
  setPlayerList(players: readonly RosterPlayer[]): void;
  setDensityParam(param: Parameter | undefined): void;
  setDensityValue(value: number): void;
  setConnected(connected: boolean): void;
  /** The player who gets the obstacles, while the switch "Oyuncunun önüne" is on; else null. */
  getTarget(): number | null;
  /** Chooses the player (the admin clicked it on the map). */
  setTarget(id: number): void;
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
    case 'none': return '';
  }
}

/** The line under the buttons while the obstacles go to one player. */
export function aheadHint(name: string): string {
  return `Bir engele basın: hemen ${name} önüne konur. Haritaya tıklamanız gerekmez.`;
}

export function createToolbar(callbacks: ToolbarCallbacks): ToolbarHandle {
  let activeTool: ToolType = { kind: 'none' };
  /** The switch "Oyuncunun önüne", and the player it is for. */
  let ahead = false;
  let target: RosterPlayer | undefined;

  const bar = document.createElement('div');
  bar.className = 'map-toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Harita araçları');

  const tools = document.createElement('div');
  tools.className = 'map-tools';
  const settings = document.createElement('div');
  settings.className = 'map-settings';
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
    showHint();
    for (const btn of buttons) {
      btn.classList.toggle('active', btn === selected);
      btn.setAttribute('aria-pressed', String(btn === selected));
    }
    callbacks.onToolChange(tool);
  }

  function showHint(): void {
    hint.textContent = activeTool.kind === 'none' && ahead && target ? aheadHint(target.name) : hintFor(activeTool);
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
      if (ahead && target) {
        if (activeTool.kind !== 'none') setActive({ kind: 'none' });
        callbacks.onObstacleAhead(target.id, type);
      } else if (activeTool.kind === 'brush' && activeTool.obstacle === type) {
        setActive({ kind: 'none' });
      } else {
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

  // ── Obstacles in front of one player: a switch, and who it is ──
  const aheadBox = document.createElement('div');
  aheadBox.className = 'map-ahead';
  const aheadLabel = document.createElement('label');
  aheadLabel.className = 'map-ahead-switch';
  const aheadSwitch = document.createElement('input');
  aheadSwitch.type = 'checkbox';
  aheadSwitch.setAttribute('role', 'switch');
  aheadSwitch.disabled = true;
  aheadLabel.append('Oyuncunun önüne', aheadSwitch);
  const picker = createDropdown({
    label: 'Engellerin önüne konacağı oyuncu',
    placeholder: 'Oyuncu seç',
    onChange: (value) => choose(Number(value)),
  });
  picker.disabled = true;
  aheadBox.append(aheadLabel, picker.element);
  settings.append(aheadBox);
  let players: readonly RosterPlayer[] = [];
  let playerListKey: string | undefined;

  function setAhead(on: boolean): void {
    ahead = on && target !== undefined;
    aheadSwitch.checked = ahead;
    bar.classList.toggle('is-ahead', ahead);
    if (ahead && activeTool.kind === 'brush') setActive({ kind: 'none' });
    showHint();
    callbacks.onTargetChange();
  }

  /** Whoever chooses a player wants the obstacles to go there: the switch goes on. */
  function choose(id: number): void {
    target = players.find((p) => p.id === id);
    setAhead(true);
  }

  aheadSwitch.addEventListener('change', () => {
    const on = aheadSwitch.checked;
    setAhead(on);
    if (on && !target) picker.open(); // first the player
  });

  function setStatus(text: string, tone: 'ok' | 'error' | 'info' = 'info'): void {
    status.textContent = text;
    status.dataset.tone = tone;
    if (statusTimer) clearTimeout(statusTimer);
    if (text) statusTimer = setTimeout(() => { status.textContent = ''; }, tone === 'error' ? 7000 : 4000);
  }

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
    getTarget(): number | null {
      return ahead && target ? target.id : null;
    },
    setTarget(id: number): void {
      picker.value = String(id);
      choose(id);
    },
    setStatus,
    setPlayerList(list: readonly RosterPlayer[]): void {
      const key = list.map(({ id, team, name, bot }) => `${id}:${team}:${name}:${bot}`).join(',');
      if (key === playerListKey) return;
      playerListKey = key;
      // The people first: they are the ones the admin looks for.
      players = [...list].sort((a, b) => Number(a.bot) - Number(b.bot) || a.id - b.id);
      const colors = playerColors(list);
      picker.setOptions(players.map((p) => ({
        value: String(p.id), label: p.name, detail: TEAM_NAMES[p.team], mark: () => playerMark(p, colors.get(p.id) ?? '#d0d4dc'),
      })));
      picker.disabled = aheadSwitch.disabled = players.length === 0;
      const gone = target && ahead && !players.some((p) => p.id === target!.id) ? target.name : null;
      target = players.find((p) => p.id === target?.id);
      setAhead(ahead);
      if (gone) setStatus(`${gone} oyundan çıktı. Başka bir oyuncu seçin.`, 'info');
    },
  };
}
