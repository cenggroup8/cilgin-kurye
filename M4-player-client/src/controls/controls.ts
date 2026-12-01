export type ControlAction = 'left' | 'right' | 'throttle' | 'brake';

export interface Control {
  seq: number;
  throttle: number;
  brake: number;
  steer: number;
}

export const STEER_IN_PER_S = 2.6;
export const STEER_SWAP_PER_S = 6;
export const STEER_OUT_PER_S = 7;
const TICK_MS = 33;
const RESEND_MS = 0;

export function rampSteer(current: number, target: number, dt: number): number {
  const rate = target === 0 ? STEER_OUT_PER_S : current !== 0 && Math.sign(target) !== Math.sign(current) ? STEER_SWAP_PER_S : STEER_IN_PER_S;
  const step = rate * dt;
  return Math.abs(target - current) <= step ? target : current + Math.sign(target - current) * step;
}

export class Controls {
  private readonly held = new Map<string, ControlAction>();
  private timer?: ReturnType<typeof setInterval>;
  private last: Control = { seq: 0, throttle: 0, brake: 0, steer: 0 };
  private steer = 0;
  private stamp = 0;
  private sentAt = 0;

  private readonly send: (control: Control) => void;
  private readonly ownClock: boolean;
  private running = false;

  /**
   * With `ownClock: false` the game loop calls `step` once per server tick, so the
   * prediction moves the bike exactly once per sent control, in step with the frames.
   */
  constructor(send: (control: Control) => void, { ownClock = true }: { ownClock?: boolean } = {}) {
    this.send = send;
    this.ownClock = ownClock;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.stamp = Date.now();
    this.publish();
    if (this.ownClock) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  /** One control for one tick of `dt` seconds (game loop clock). */
  step(dt: number): void {
    if (!this.running) return;
    this.steer = rampSteer(this.steer, this.target().steer, dt);
    this.publish();
  }

  private tick(): void {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.stamp) / 1000);
    this.stamp = now;
    const target = this.target().steer;
    this.steer = rampSteer(this.steer, target, dt);
    const v = this.values();
    if (v.steer !== this.last.steer || v.throttle !== this.last.throttle || v.brake !== this.last.brake || now - this.sentAt >= RESEND_MS) this.publish();
  }

  stop(): void {
    this.clear();
    clearInterval(this.timer);
    this.timer = undefined;
    this.running = false;
  }

  set(source: string, action?: ControlAction): void {
    if (action === undefined) this.held.delete(source);
    else this.held.set(source, action);
    this.publishChange();
  }

  clear(): void {
    this.held.clear();
    this.steer = 0;
    // Letting go must reach the server even between game loop steps.
    if (this.running && !this.ownClock) this.publish();
    else this.publishChange();
  }

  /** Can also be called on a prediction tick. Each published input has its own sequence. */
  publish(): void {
    this.last = { seq: this.last.seq + 1, ...this.values() };
    this.sentAt = Date.now();
    this.send(this.last);
  }

  private target(): Omit<Control, 'seq'> {
    const actions = new Set(this.held.values());
    return {
      throttle: Number(actions.has('throttle')),
      brake: Number(actions.has('brake')),
      steer: Number(actions.has('right')) - Number(actions.has('left')),
    };
  }

  private values(): Omit<Control, 'seq'> {
    const t = this.target();
    return { throttle: t.throttle, brake: t.brake, steer: Math.round(this.steer * 1000) / 1000 };
  }

  private publishChange(): void {
    if (this.timer === undefined) return;
    this.tick();
  }

  get active(): boolean {
    return this.running;
  }
}

const keys: ReadonlyMap<string, ControlAction> = new Map([
  ['ArrowLeft', 'left'], ['KeyA', 'left'],
  ['ArrowRight', 'right'], ['KeyD', 'right'],
  ['ArrowUp', 'throttle'], ['KeyW', 'throttle'],
  ['ArrowDown', 'brake'], ['KeyS', 'brake'],
]);

/** Attach the four buttons in a game screen to shared pointer and keyboard inputs. */
export function bindControls(root: HTMLElement, controls: Controls): () => void {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const clearPointers: (() => void)[] = [];
  for (const action of ['left', 'right', 'throttle', 'brake'] as const) {
    const button = root.querySelector<HTMLButtonElement>(`button[data-control="${action}"]`);
    if (!button) continue;
    const pointers = new Set<number>();
    const release = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      controls.set(`pointer:${event.pointerId}`);
      button.classList.toggle('held', pointers.size > 0);
    };
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pointers.add(event.pointerId);
      controls.set(`pointer:${event.pointerId}`, action);
      button.classList.add('held');
    }, options);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      button.addEventListener(type, release, options);
    }
    clearPointers.push(() => {
      pointers.clear();
      button.classList.remove('held');
    });
  }
  window.addEventListener('keydown', (event) => {
    const action = keys.get(event.code);
    if (!action || (event.target instanceof HTMLElement &&
      (event.target.closest('input, textarea, select') || event.target.isContentEditable))) return;
    event.preventDefault();
    controls.set(`key:${event.code}`, action);
  }, options);
  window.addEventListener('keyup', (event) => {
    if (keys.has(event.code)) controls.set(`key:${event.code}`);
  }, options);
  const clear = () => {
    clearPointers.forEach((reset) => reset());
    controls.clear();
  };
  window.addEventListener('blur', clear, options);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear();
  }, options);
  return () => {
    listeners.abort();
    clear();
  };
}
