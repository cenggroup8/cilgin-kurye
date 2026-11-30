// Which address a phone on the same Wi-Fi opens, for the development server (M4-3, #45).
//
// A Windows laptop often has more network adapters than the Wi-Fi one (WSL, Hyper-V,
// VirtualBox, VPN). Their addresses are not reachable from a phone, so the Wi-Fi adapter
// comes first and the QR code shows its address.
import QRCode from "qrcode";

export interface LanAddress {
  /** Adapter name, for example "Wi-Fi" or "vEthernet (WSL)". */
  name: string;
  address: string;
}

/** What `os.networkInterfaces()` gives, only the fields used here. */
export type Interfaces = Record<string, ReadonlyArray<{ family: string | number; address: string; internal: boolean }> | undefined>;

const WIFI = /wi-?fi|wlan|wireless|^wl|^en0$/i;
const VIRTUAL = /vethernet|virtualbox|vbox|vmware|wsl|docker|hyper-v|tailscale|zerotier|utun|bluetooth|loopback|bridge/i;

/** IPv4 addresses a phone could reach, the most likely Wi-Fi first. */
export function phoneAddresses(interfaces: Interfaces): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list ?? []) {
      const v4 = a.family === "IPv4" || a.family === 4;
      // 169.254.x.x: the adapter got no address from a network.
      if (!v4 || a.internal || a.address.startsWith("169.254.")) continue;
      out.push({ name, address: a.address });
    }
  }
  // sort is stable: addresses of the same rank keep the order of the system.
  return out.sort((x, y) => rank(x) - rank(y));
}

function rank(a: LanAddress): number {
  const kind = WIFI.test(a.name) ? 0 : VIRTUAL.test(a.name) ? 2 : 1;
  const ip = a.address;
  const range = ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
  return kind * 10 + range;
}

/** The page address for a phone. With a game code the join screen fills it in (`?code=`, as M2's QR). */
export function phoneUrl(address: string, port: number, code?: string): string {
  return `http://${address}:${port}/${code ? `?code=${code}` : ""}`;
}

/** A small QR code made of text, for the terminal (the same library and size as M2). */
export function qrTerminal(text: string): Promise<string> {
  return QRCode.toString(text, { type: "terminal", small: true });
}
