// `npm start`: the game server on the LAN. Phones scan the QR code, the admin opens /admin.
import { BOARD_PORT } from "./board.js";
import { startGameServer } from "./game-server.js";

const port = Number(process.env.PORT ?? 8080);
const seed = process.env.SEED === undefined ? undefined : Number(process.env.SEED);

// BOARD_PORT=off: no LED board link.
const boardPort = process.env.BOARD_PORT === "off" ? null : Number(process.env.BOARD_PORT ?? BOARD_PORT);

const server = await startGameServer({ port, seed, publicHost: process.env.PUBLIC_HOST, boardPort });

console.log(`Çılgın Kurye sunucusu: port ${server.m2.port}`);
console.log(`  telefon: ${server.m2.joinUrl()}`);
// "localhost" opens the admin only on this computer. Another computer needs the address of the network,
// the same host as the phone link (the LAN address, or PUBLIC_HOST).
const lan = new URL(server.m2.joinUrl()).origin;
console.log(`  admin:   http://localhost:${server.m2.port}/admin   (bu bilgisayarda)`);
console.log(`  admin:   ${lan}/admin/   (başka bilgisayardan: aynı Wi-Fi'da olmalı)`);
console.log(`  oyun kodu: ${server.m2.gameCode.value}`);
console.log(`  LED tahta: ${server.board ? `port ${boardPort} (TCP ve UDP)` : "kapalı"}`);

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  await server.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
