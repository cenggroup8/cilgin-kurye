import { networkInterfaces } from "node:os";
import QRCode from "qrcode";

/** Networks that no phone can reach: virtual machines, containers, VPNs. */
const VIRTUAL = /^(bridge|br-|docker|veth|virbr|vmnet|vboxnet|vethernet|vmware|virtualbox|utun|tun|tap|wg|zt|tailscale|awdl|llw)/i;
const WIFI = /^(en0$|wl|wi-?fi)/i;

/**
 * The IPv4 address of the main computer on the local network: Wi-Fi first, then a cable, and a
 * virtual network only when there is nothing else. Asked again each time, because the computer
 * may move to another network while the server runs.
 */
export function lanAddress(interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string {
  let best = { address: "127.0.0.1", rank: Infinity };
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      // 169.254.x.x: the interface got no address from a network.
      const rank = a.address.startsWith("169.254.") ? 3 : VIRTUAL.test(name) ? 2 : WIFI.test(name) ? 0 : 1;
      if (rank < best.rank) best = { address: a.address, rank };
    }
  }
  return best.address;
}

/** The address a phone opens. The QR code holds exactly this text. */
export function joinUrl(host: string, port: number, code: string): string {
  return `http://${host}:${port}/?code=${code}`;
}

export function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 1 });
}

export function qrTerminal(text: string): Promise<string> {
  return QRCode.toString(text, { type: "terminal", small: true });
}
