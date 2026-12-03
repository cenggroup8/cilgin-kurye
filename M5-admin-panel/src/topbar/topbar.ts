import type { AdminConnection, ConnectionStatus } from '../comm/connection.ts';
import type { AdminCommand, AdminState, BoardData, LogEntry, Phase } from '../comm/protocol.ts';
import { serverError } from '../params/paramModel.ts';
import { mockQuakeRadius } from '../ui/quakePreview.ts';

type MatchCommand = 'start' | 'pause' | 'resume' | 'end' | 'reset';

const labels: Readonly<Record<string, string>> = {
  start: 'Maçı başlat', pause: 'Maçı duraklat', resume: 'Maça devam et', end: 'Maçı bitir',
  reset: 'Maçı sıfırla', new_code: 'Yeni oyun kodu', quake: 'Deprem başlat',
  param_set: 'Parametreyi değiştir', param_reset: 'Parametreleri sıfırla',
  obstacle_add: 'Engel ekle', obstacle_remove: 'Engeli kaldır',
  road_close: 'Yolu kapat', obstacle_ahead: 'Oyuncunun önüne engel ekle',
};
const phaseLabels: Record<Phase, string> = {
  lobby: 'Lobi', countdown: 'Geri sayım', playing: 'Oyun', paused: 'Duraklatıldı', ended: 'Bitti',
};
const connectionLabels: Record<ConnectionStatus, string> = {
  connecting: 'Sunucuya bağlanıyor…',
  reconnecting: 'Bağlantı kesildi. Yeniden bağlanıyor…',
  replaced: 'Başka bir yönetici bağlandı. Bu oturum kapatıldı.',
  connected: '',
};
const allowed: Record<MatchCommand, readonly Phase[]> = {
  start: ['lobby'], pause: ['countdown', 'playing'], resume: ['paused'], end: ['countdown', 'playing', 'paused'],
  reset: ['ended'],
};

export function commandLabel(name: string): string {
  return Object.hasOwn(labels, name) ? labels[name] : name;
}

export interface TopbarOptions {
  confirmEnd?: () => boolean | Promise<boolean>;
  onQuakeAccepted?: (args: { mag: number; zone: number }) => void;
}

export function bindTopbar(connection: AdminConnection, log: (entry: LogEntry) => void, options: TopbarOptions = {}) {
  const confirmEnd = options.confirmEnd ?? (() => window.confirm('Maç bitirilsin mi? Bu işlem geri alınamaz.'));
  const status = document.querySelector<HTMLElement>('#connection')!;
  const phase = document.querySelector<HTMLElement>('#phase')!;
  const remaining = document.querySelector<HTMLElement>('#remaining')!;
  const code = document.querySelector<HTMLElement>('#game-code')!;
  const join = document.querySelector<HTMLElement>('#lobby-join')!;
  const qr = join.querySelector('img')!;
  const qrStatus = join.querySelector('p')!;
  const boardStatus = document.querySelector<HTMLElement>('#board-status')!;
  const buttons = document.querySelectorAll<HTMLButtonElement>('button[data-command]');
  const quake = document.querySelector<HTMLFormElement>('#quake')!;
  const quakeButton = quake.querySelector<HTMLButtonElement>('button')!;
  const quickQuake = document.querySelector<HTMLButtonElement>('#quake-quick')!;
  const quickZone = document.querySelector<HTMLSelectElement>('#quake-quick-zone')!;
  const quickPreset = document.querySelector<HTMLElement>('#quake-quick-preset')!;
  const detailRadius = document.querySelector<HTMLElement>('#quake-detail-radius')!;
  const detailZone = quake.querySelector<HTMLSelectElement>('select[name="zone"]')!;
  quickZone.replaceChildren(...Array.from(detailZone.options, (option) => option.cloneNode(true)));
  const radiusText = (select: HTMLSelectElement) => `Örnek yarıçap ${mockQuakeRadius(Number(select.value))} m`;
  const showQuickPreset = () => { quickPreset.textContent = `Büyüklük 5 · ${radiusText(quickZone)}`; };
  const showDetailRadius = () => { detailRadius.textContent = radiusText(detailZone); };
  showQuickPreset();
  showDetailRadius();
  detailZone.addEventListener('change', showDetailRadius);
  const quickQuakeFeedback = document.querySelector<HTMLElement>('#quake-quick-feedback')!;
  let currentPhase: Phase | undefined;
  let connected = false;
  let busy = false;

  qr.addEventListener('load', () => {
    qr.hidden = false;
    qrStatus.textContent = 'Telefonunun kamerasıyla kodu okut.';
  });
  qr.addEventListener('error', () => {
    qr.hidden = true;
    qrStatus.textContent = 'QR yüklenemedi. Üstteki oyun koduyla katılabilirsin.';
  });

  function updateJoinCode(gameCode: string) {
    join.hidden = !connected || currentPhase !== 'lobby' || !/^\d{6}$/.test(gameCode);
    if (join.hidden) {
      qr.removeAttribute('src');
      return;
    }
    const source = `/qr.svg?code=${gameCode}`;
    if (qr.getAttribute('src') === source) return;
    qr.hidden = true;
    qrStatus.textContent = 'QR yükleniyor…';
    qr.src = source;
  }

  function updateButtons() {
    for (const button of buttons) {
      const command = button.dataset.command as MatchCommand;
      button.disabled = busy || !connected || !currentPhase || !allowed[command].includes(currentPhase);
      if (command === 'resume') button.hidden = currentPhase !== 'paused';
      if (command === 'pause') button.hidden = currentPhase === 'paused';
      if (command === 'reset') button.hidden = currentPhase !== 'ended';
    }
    const quakeDisabled = busy || !connected || (currentPhase !== 'playing' && currentPhase !== 'paused');
    quakeButton.disabled = quickQuake.disabled = quakeDisabled;
    quickZone.disabled = busy;
  }

  function updateState(state: AdminState) {
    currentPhase = state.phase;
    phase.textContent = phaseLabels[state.phase];
    const seconds = Math.ceil(Math.max(0, state.timeLeftSeconds));
    remaining.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    remaining.dataset.urgent = String(state.phase === 'playing' && seconds <= 30);
    code.textContent = state.gameCode;
    updateJoinCode(state.gameCode);
    updateButtons();
  }

  function updateBoard(board: BoardData) {
    boardStatus.classList.toggle('online', board.connected);
    boardStatus.textContent = board.connected ? 'Tahta bağlı' : 'Tahta bağlı değil';
  }

  async function send(command: AdminCommand, feedback?: HTMLElement) {
    if (!connected || busy) return;
    busy = true;
    updateButtons();
    if (feedback) feedback.textContent = 'Gönderiliyor…';
    try {
      if (command.name === 'end' && !(await confirmEnd())) return;
      const response = await connection.command(command);
      if (response.ok && command.name === 'quake') options.onQuakeAccepted?.(command.args);
      const label = commandLabel(command.name);
      const message = response.ok ? `${label} · Kabul edildi` : `${label} · ${serverError(response.error)}`;
      if (feedback) feedback.textContent = response.ok ? 'Deprem başlatıldı.' : serverError(response.error);
      log({ time: Date.now(), message });
    } finally {
      busy = false;
      updateButtons();
    }
  }

  for (const button of buttons) {
    button.addEventListener('click', () => void send({ name: button.dataset.command as MatchCommand }));
  }
  quake.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = new FormData(quake);
    if (!quakeButton.disabled) void send({
      name: 'quake',
      args: { mag: Number(fields.get('mag')), zone: Number(fields.get('zone')) },
    });
  });
  quickQuake.addEventListener('click', () => {
    if (!quickQuake.disabled) void send({ name: 'quake', args: { mag: 5, zone: Number(quickZone.value) } }, quickQuakeFeedback);
  });
  quickZone.addEventListener('change', () => {
    showQuickPreset();
    quickQuakeFeedback.textContent = '';
  });

  return connection.subscribe((update) => {
    switch (update.t) {
      case 'connection':
        connected = update.status === 'connected';
        status.hidden = connected;
        status.textContent = connectionLabels[update.status];
        updateJoinCode(code.textContent ?? '');
        updateButtons();
        break;
      case 'snapshot':
        updateState(update.state);
        updateBoard(update.board);
        break;
      case 'state':
        updateState(update.state);
        break;
      case 'board':
        updateBoard(update.board);
        break;
    }
  });
}
