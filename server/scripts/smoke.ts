// `npm run smoke`: the whole game server end to end, in one process, in under 10 seconds.
//
// The real server (M1 + M2 + board link) with two phones, the admin panel and the
// LED board emulator of M6-5 (tools/emulators), all on real sockets on this computer.
// Each step prints ✓ or ✗; the exit code is 1 when a step fails. No hardware needed.
//
//   npm run smoke            all steps
//   npm run smoke -- -v      also what the board received at each step

import { BoardEmulator } from "../../tools/emulators/src/board/boardEmulator.js";
import { TestLink, waitFor } from "../../M2-network/test/helpers.js";
import { startGameServer } from "../src/game-server.js";

const verbose = process.argv.includes("-v");
type BoardState = { ph: number; tl: number; p: number[][]; dp: number[][]; ob: number[][]; eq: number[]; win?: number };

let failed = 0;
const started = Date.now();
async function step(name: string, run: () => Promise<string | void>): Promise<void> {
  const t0 = Date.now();
  try {
    const note = await run();
    console.log(`✓ ${name}${note ? ` (${note})` : ""} · ${Date.now() - t0} ms`);
  } catch (e) {
    failed++;
    console.log(`✗ ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}
const until = <T>(what: string, get: () => T | undefined, ms = 3000) =>
  waitFor(get, ms).catch(() => {
    throw new Error(`timed out: ${what}`);
  });

const server = await startGameServer({
  port: 0,
  boardPort: 0,
  boardHost: "127.0.0.1",
  seed: 7,
  run: true,
  logDir: false,
  match: { countdownTicks: 15, lostWaitTicks: 300 },
});

let board: BoardState | null = null;
const vibrates: { mask: number; duty: number; ms: number }[] = [];
const configs: { bright: number }[] = [];
const emu = new BoardEmulator({
  host: "127.0.0.1",
  port: server.board!.listenPort,
  events: {
    state: (d) => {
      board = d as BoardState;
    },
    config: (d) => configs.push(d as { bright: number }),
    vibrate: (d) => vibrates.push(d),
  },
});
const links: TestLink[] = [];
const open = async (path?: string) => {
  const l = await TestLink.open(server.m2.port, path);
  links.push(l);
  return l;
};
const show = (label: string) => {
  if (verbose && board) console.log(`    tahta ${label}:`, JSON.stringify({ ...board, p: board.p.map((p) => p.slice(0, 4)) }));
};
const b = () => board as BoardState;
let id = 0;
let admin!: TestLink;
async function command(name: string, args: Record<string, unknown> = {}): Promise<void> {
  admin.send({ t: "cmd", id: ++id, name, args });
  const want = id;
  const r = await until(`reply to ${name}`, () => admin.messages.find((m) => m.t === "reply" && m.id === want));
  check(r.ok, `${name} refused: ${r.error}`);
}
const quake = () => server.admin.hazards.quakes.active;

await step("sunucu açıldı, tahta emülatörü bağlandı ve ayar aldı", async () => {
  await emu.start();
  await until("board link", () => (emu.connected && server.board!.port.connected && configs.length > 0 ? true : undefined), 5000);
  await until("first board state", () => board ?? undefined);
  return `oyun kodu ${server.m2.gameCode.value}, tahta portu ${server.board!.listenPort}`;
});

await step("boş lobide tahtada motor yok", async () => {
  check(b().ph === 0, `phase ${b().ph}`);
  check(b().p.length === 0, `${b().p.length} riders on the board`);
});

let phoneA!: TestLink;
await step("iki telefon katıldı; dolu takıma üçüncüsü alınmadı", async () => {
  phoneA = await open();
  await phoneA.hello("smoke-a", server.m2.gameCode.value, "Ayşe");
  phoneA.send({ t: "join", team: 1 });
  const a = await phoneA.next("joined");
  const phoneB = await open();
  await phoneB.hello("smoke-b", server.m2.gameCode.value, "Berk");
  phoneB.send({ t: "join", team: 1 });
  await phoneB.next("joined");
  const phoneC = await open();
  await phoneC.hello("smoke-c", server.m2.gameCode.value, "Can");
  phoneC.send({ t: "join", team: 1 });
  const err = await phoneC.next("error");
  check(err.reason === "bad_join", `third phone: ${JSON.stringify(err)}`);
  phoneC.close();
  check(a.player === 0 && a.team === 1, `first phone ${JSON.stringify(a)}`);
  return `roster ${server.match.roster.length}`;
});

await step("lobide tahta yalnız katılan iki oyuncuyu gösteriyor", async () => {
  await until("two riders on the board", () => (b().p.length === 2 ? true : undefined));
  show("lobi");
  check(b().p.every((p) => p[1] === 1), "team 1");
});

await step("admin paneli bağlandı, anlık görüntü geldi", async () => {
  admin = await open("/ws/admin");
  admin.send({ t: "snapshot_get" });
  const s = await admin.next("snapshot");
  check(s.state.phase === "lobby", `phase ${s.state.phase}`);
  check(s.board?.connected === true, "board shown as connected");
  return `${s.params.length} parametre`;
});

await step("başlat: geri sayım, oyun; botlar boş yerleri doldurdu", async () => {
  await command("param_set", { name: "quake.duration_s", value: 3 }); // two earthquakes in a short run
  await command("start");
  await until("countdown on the board", () => (b().ph === 1 ? true : undefined));
  await until("game on the board", () => (b().ph === 2 ? true : undefined));
  show("oyun");
  check(b().p.length === 8, `${b().p.length} riders`);
  await until("phone state in play", () => phoneA.messages.find((m) => m.s?.phase === "playing"));
  return `kalan ${b().tl} sn`;
});

await step("admin engeli tahtaya ve telefona gitti", async () => {
  await command("obstacle_add", { type: "road_work", segment: 7, lane: 0, pos: 0.5 });
  await until("obstacle on the board", () => (b().ob.some((o) => o[0] === 7 && o[1] === 2) ? true : undefined));
  await until("obstacle on the phone", () => phoneA.messages.find((m) => m.s?.obstacles?.some((o: { segment: number }) => o.segment === 7)));
});

await step("tahtaya vuruş: M1 depremi, telefon ve admin gördü", async () => {
  await command("param_set", { name: "board.hit_sensor", value: 0 });
  emu.hit(4, 9);
  await new Promise((r) => setTimeout(r, 200));
  check(!quake(), "a hit with the sensor off started an earthquake");
  await command("param_set", { name: "board.hit_sensor", value: 1 });
  emu.hit(2, 6);
  await until("quake in M1", () => quake() ?? undefined);
  check(quake()!.source === "hand" && quake()!.zone === 2, JSON.stringify(quake()));
  await until("quake on the board", () => (b().eq.length > 0 ? true : undefined));
  await until("quake on the phone", () => phoneA.messages.find((m) => m.s?.quake?.active));
  await until("quake on the admin", () => admin.messages.find((m) => m.t === "board" && m.board?.quake?.source === "hand"));
  show("deprem");
  return `güç ${quake()!.magnitude}, yarıçap ${quake()!.radius} m`;
});

await step("deprem bitti", async () => {
  await until("quake over", () => (quake() ? undefined : true), 8000);
});

await step("admin depremi (tüm tahta): titreşim, motor olayı, tüm şehir", async () => {
  await command("quake", { mag: 5, zone: -1 });
  await until("vibrate command", () => (vibrates.length > 0 ? true : undefined));
  await until("quake after the motors", () => quake() ?? undefined);
  const q = quake()!;
  check(q.source === "motors" && q.zone === -1 && q.radius >= 350, JSON.stringify({ src: q.source, zone: q.zone, r: q.radius }));
  return `maske ${vibrates[0]!.mask}, güç ${vibrates[0]!.duty}`;
});

await step("duraklat ve devam: tahta duraklatma görünümüne geçip döndü", async () => {
  await command("pause");
  await until("pause on the board", () => (b().ph === 3 ? true : undefined));
  await command("resume");
  await until("game on the board", () => (b().ph === 2 ? true : undefined));
});

await step("telefon koptu, aynı oyuncu olarak geri döndü", async () => {
  phoneA.close();
  await until("lost in M1", () => (server.world.players[0]!.connected ? undefined : true));
  phoneA = await open();
  await phoneA.hello("smoke-a", server.m2.gameCode.value, "Ayşe");
  const again = await phoneA.next("joined");
  check(again.player === 0 && again.team === 1, JSON.stringify(again));
  await until("back in M1", () => (server.world.players[0]!.connected ? true : undefined));
});

await step("admin parlaklığı tahtaya yeni ayar olarak gitti", async () => {
  const before = configs.length;
  await command("param_set", { name: "board.brightness", value: 0.9 });
  await until("new config", () => (configs.length > before ? true : undefined));
  check(Math.abs(configs.at(-1)!.bright - 0.9) < 1e-3, `bright ${configs.at(-1)!.bright}`);
});

await step("bitir: tahta bitiş görünümü ve kazananlar", async () => {
  await command("end");
  await until("end on the board", () => (b().ph === 4 ? true : undefined));
  check(typeof b().win === "number" && b().win! > 0, `win ${b().win}`);
  return `kazanan bitleri ${b().win}`;
});

await step("sıfırla: lobi, botlar gitti, insanlar kaldı", async () => {
  await command("reset");
  await until("lobby on the board", () => (b().ph === 0 && b().p.length === 2 ? true : undefined));
});

await step("tahta bağlantısı ölçümleri temiz", async () => {
  const m = server.board!.link.metrics();
  check(m.connected && m.badMessages === 0, JSON.stringify(m));
  check(emu.stats.badMessages === 0 && emu.stats.statesReceived > 50, JSON.stringify(emu.stats));
  return `${m.statesSent} durum gönderildi, gecikme ${m.delayMs} ms, kayıp %${m.lossPct}`;
});

for (const l of links) l.close();
await emu.close();
await server.close();
const total = ((Date.now() - started) / 1000).toFixed(1);
console.log(failed ? `\n${failed} adım başarısız (${total} sn)` : `\nHepsi geçti (${total} sn)`);
process.exit(failed ? 1 : 0);
