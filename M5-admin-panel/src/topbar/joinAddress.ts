// The address in the QR code changes when the computer of the server moves to another network.
// While the QR code is on the page, this asks the server for the address and tells when it is new.

const EVERY_MS = 3000;

type Fetch = (url: string) => Promise<Pick<Response, 'ok' | 'json'>>;

/** The address without the game code, as a person reads it: `192.168.1.20:8080`. */
export function shortAddress(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

export class JoinAddress {
  private readonly onChange: (url: string) => void;
  private readonly get: Fetch;
  private code = '';
  private url = '';
  private timer?: ReturnType<typeof setInterval>;

  constructor(onChange: (url: string) => void, get: Fetch = (url) => fetch(url)) {
    this.onChange = onChange;
    this.get = get;
  }

  /** Starts to watch the address of this game code. The first answer also counts as a change. */
  watch(code: string): void {
    if (code === this.code) return;
    this.stop();
    this.code = code;
    void this.check();
    this.timer = setInterval(() => void this.check(), EVERY_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.code = this.url = '';
  }

  async check(): Promise<void> {
    const code = this.code;
    if (!code) return;
    try {
      const answer = await this.get(`/join.json?code=${code}`);
      const url: unknown = answer.ok ? (await answer.json()).url : undefined;
      // The code may have changed while the answer was on its way.
      if (typeof url !== 'string' || code !== this.code || url === this.url) return;
      this.url = url;
      this.onChange(url);
    } catch {
      // The server is away for a moment, for example while the network changes. The next round asks again.
    }
  }
}
