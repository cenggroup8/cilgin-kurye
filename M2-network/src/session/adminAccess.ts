// Who may open the admin link (M2-1): the page must come from this server.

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
