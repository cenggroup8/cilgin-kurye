import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Who may open the admin link (M2-1): the page must come from this server, and with a PIN
// the first message must bring it (contracts/messages.md, "Admin login").

/** 32 letters and digits without the ones that look alike (0 O, 1 I). */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** A new random PIN of 8 characters. */
export function newAdminPin(): string {
  return [...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

const digest = (pin: string) => createHash("sha256").update(pin.trim().toUpperCase()).digest();

/** Small and capital letters are the same. Takes the same time for every wrong PIN. */
export function samePin(given: unknown, pin: string): boolean {
  return typeof given === "string" && timingSafeEqual(digest(given), digest(pin));
}

/**
 * A browser always sends the address of the page in `Origin`. A page of another site must not
 * drive the admin link. Programs without a page send no `Origin` and pass. The port may differ:
 * the demo pages run on their own port of the same computer.
 */
export function sameSite(origin: string | undefined, host: string | undefined): boolean {
  if (origin === undefined) return true;
  const from = hostOf(origin);
  return from !== null && from === hostOf(`http://${host}`);
}

function hostOf(address: string): string | null {
  try {
    const name = new URL(address).hostname;
    return name === "127.0.0.1" || name === "[::1]" ? "localhost" : name;
  } catch {
    return null;
  }
}
