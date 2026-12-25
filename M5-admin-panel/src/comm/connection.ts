import { encode } from '@msgpack/msgpack';
import { decodeAdminMessage, type AdminCommand, type AdminMessage, type ChangeMark, type CommandResult } from './protocol.ts';

export type ConnectionStatus = 'connecting' | 'reconnecting' | 'connected' | 'replaced' | 'locked';

export type AdminUpdate =
  | { t: 'connection'; status: ConnectionStatus }
  | { t: 'mark'; mark: ChangeMark }
  | Exclude<AdminMessage, { t: 'reply' | 'error' | 'log' }>;

interface Pending {
  resolve: (result: CommandResult) => void;
  name: string;
  timer: ReturnType<typeof setTimeout>;
}

export class AdminConnection {
  private readonly url: string;
  private pin?: string;
  private readonly subscribers = new Set<(event: AdminUpdate) => void>();
  private readonly pending = new Map<number, Pending>();
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private syncDeadline?: ReturnType<typeof setTimeout>;
  private status: ConnectionStatus = 'connecting';
  private nextId = 1;
  private retryDelay = 750;

  /** `pin`: the PIN of the admin page, when it is known already. */
  constructor(url: string, pin?: string) {
    this.url = url;
    this.pin = pin;
  }

  /** The server refused the PIN (status `locked`): try again with this one. */
  unlock(pin: string): void {
    if (this.status !== 'locked') return;
    this.pin = pin;
    this.setStatus('connecting');
    this.start();
  }

  subscribe(listener: (event: AdminUpdate) => void): () => void {
    this.subscribers.add(listener);
    this.notify(listener, { t: 'connection', status: this.status });
    return () => this.subscribers.delete(listener);
  }

  start(): void {
    if (this.socket || this.retry !== undefined || this.status === 'replaced' || this.status === 'locked') return;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    let requestedAfterState = false;
    const requestSnapshot = () => socket.send(encode({ t: 'snapshot_get' }));
    socket.binaryType = 'arraybuffer';
    this.syncDeadline = setTimeout(() => socket.close(), 5000);
    socket.addEventListener('open', () => {
      if (socket !== this.socket) return;
      // The PIN must be the first message; a server without a PIN ignores it.
      if (this.pin !== undefined) socket.send(encode({ t: 'login', pin: this.pin }));
      requestSnapshot();
    });
    socket.addEventListener('message', ({ data }) => {
      if (socket !== this.socket) return;
      const message = decodeAdminMessage(data);
      if (!message) return;
      if (message.t === 'snapshot') {
        clearTimeout(this.syncDeadline);
        this.retryDelay = 750;
        this.emit(message);
        this.setStatus('connected');
      } else if (message.t === 'error') {
        const { ref, reason } = message;
        if (reason === 'bad_pin') return; // the link closes with 4003 now
        this.emit({ t: 'event', entry: { time: Date.now(), message: ref ? `${ref} · ${reason}` : reason } });
      } else if (this.status === 'connected') {
        if (message.t === 'reply') this.reply(message);
        else if (message.t === 'log') {
          for (const entry of message.entries) this.emit({ t: 'event', entry });
        } else this.emit(message);
      } else if (message.t === 'state' && !requestedAfterState) {
        // M2 can answer with an empty snapshot before the first game tick.
        requestedAfterState = true;
        requestSnapshot();
      }
    });
    socket.addEventListener('close', ({ code }) => {
      if (socket !== this.socket) return;
      this.socket = undefined;
      clearTimeout(this.syncDeadline);
      this.failPending('disconnected');
      // M2-1 (#58) closes the old tab with this code when a second admin joins.
      if (code === 4001) {
        this.setStatus('replaced');
        return;
      }
      // No or a wrong PIN: trying again would not help, the page asks for it.
      if (code === 4003) {
        this.setStatus('locked');
        return;
      }
      this.setStatus('reconnecting');
      this.retry = setTimeout(() => {
        this.retry = undefined;
        this.start();
      }, this.retryDelay);
      this.retryDelay = Math.min(5000, this.retryDelay * 2);
    });
  }

  stop(): void {
    clearTimeout(this.retry);
    clearTimeout(this.syncDeadline);
    this.retry = undefined;
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    this.failPending('disconnected');
    this.setStatus('connecting');
  }

  command(command: AdminCommand): Promise<CommandResult> {
    const socket = this.socket;
    if (this.status !== 'connected' || socket?.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, error: 'not_connected' });
    }
    const id = this.nextId++;
    const name = command.name === 'param_set' ? command.args.name : command.name;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: 'timeout' });
      }, 5000);
      this.pending.set(id, { resolve, name, timer });
      try {
        socket.send(encode({ t: 'cmd', id, ...command }));
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: 'disconnected' });
      }
    });
  }

  private reply({ id, ...result }: Extract<AdminMessage, { t: 'reply' }>): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (result.ok) {
      pending.resolve({ ok: true });
      this.emit({ t: 'mark', mark: { name: pending.name, time: Date.now() } });
    } else {
      pending.resolve({ ok: false, error: result.error });
    }
  }

  private failPending(error: string): void {
    for (const { resolve, timer } of this.pending.values()) {
      clearTimeout(timer);
      resolve({ ok: false, error });
    }
    this.pending.clear();
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.emit({ t: 'connection', status });
  }

  private emit(event: AdminUpdate): void {
    for (const listener of this.subscribers) this.notify(listener, event);
  }

  private notify(listener: (event: AdminUpdate) => void, event: AdminUpdate): void {
    try {
      listener(event);
    } catch (error) {
      console.error('Admin update listener failed', error);
    }
  }
}
