import { decode, encode } from '@msgpack/msgpack';
import { bindControls, Controls } from '../../src/controls/controls.ts';
import type { recordedState } from './recording.ts';

const form = document.querySelector<HTMLFormElement>('form')!;
const controlsRoot = document.querySelector<HTMLElement>('#controls')!;
const status = document.querySelector<HTMLElement>('#status')!;
const phase = document.querySelector<HTMLElement>('#phase')!;
const eventText = document.querySelector<HTMLElement>('#event')!;
const controlText = document.querySelector<HTMLElement>('#control')!;
let socket: WebSocket | undefined;
let lastState = -1;
let frames = 0;
let lastPing = performance.now();
const phaseLabel: Record<string, string> = {
  lobby: 'Lobi', countdown: 'Geri sayım', playing: 'Oyun', paused: 'Duraklatıldı', ended: 'Bitti',
};
const controls = new Controls((control) => send({ t: 'control', ...control }));

bindControls(controlsRoot, controls);
requestAnimationFrame(function countFrame() {
  frames++;
  requestAnimationFrame(countFrame);
});

function send(message: object) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(encode(message));
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  controls.stop();
  controlsRoot.hidden = true;
  socket?.close();
  const fields = new FormData(form);
  let key = localStorage.getItem('cilgin-m4-demo-key');
  if (!key) {
    key = Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16)).join('-');
    localStorage.setItem('cilgin-m4-demo-key', key);
  }
  const link = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  socket = link;
  let playerId: number | undefined;
  lastState = -1;
  frames = 0;
  lastPing = performance.now();
  link.binaryType = 'arraybuffer';
  status.textContent = 'Bağlanıyor…';
  link.addEventListener('open', () => {
    if (link === socket) send({ t: 'hello', key, name: fields.get('name'), code: fields.get('code') });
  });
  link.addEventListener('message', ({ data }) => {
    if (link !== socket || !(data instanceof ArrayBuffer)) return;
    const message = decode(data) as Record<string, unknown>;
    switch (message.t) {
      case 'welcome':
        send({ t: 'join', team: Number(fields.get('team')) });
        break;
      case 'joined':
        playerId = Number(message.player);
        status.textContent = `Oyuncu ${playerId + 1} bağlandı.`;
        controlsRoot.hidden = false;
        controls.start();
        break;
      case 'state': {
        const state = message.s as ReturnType<typeof recordedState>;
        const player = state.players.find(({ index }) => index === playerId);
        lastState = Number(message.seq);
        phase.textContent = phaseLabel[state.phase] +
          (typeof state.countdownTicksLeft === 'number' ? ` · ${Math.ceil(state.countdownTicksLeft / 30)}` : '');
        eventText.textContent = state.quake ? 'Deprem' : player?.pose.fallen ? 'Düşme' : state.obstacles.length ? 'Yol çalışması' : '—';
        controlText.textContent = player ? `Sunucu #${player.control.seq}` : '—';
        break;
      }
      case 'ping': {
        const now = performance.now();
        const fps = Math.min(1000, 1000 * frames / Math.max(1, now - lastPing));
        send({ t: 'pong', id: message.id, ct: Date.now(), fps, last: lastState });
        frames = 0;
        lastPing = now;
        break;
      }
      case 'error':
        status.textContent = `Katılım hatası (${message.reason}).`;
        break;
    }
  });
  link.addEventListener('close', ({ code }) => {
    if (link !== socket) return;
    if (code !== 4003) status.textContent = 'Bağlantı kesildi. Yeniden katılabilirsin.';
    controls.stop();
    controlsRoot.hidden = true;
  });
});
