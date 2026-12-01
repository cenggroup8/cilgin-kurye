// M1-4 demo: an earthquake in zone 4 (the middle of the city), strength 7.
// Runs without M2, M3 and the game loop: this script plays their part and calls the
// earthquake and the obstacle list tick by tick, as the loop will do. Eight players
// stand still at fixed places. Times are real: 5 s of shaking, 30 s of road work.
//   npm run demo:quake
import { ObstacleList } from "../../src/hazards/obstacles.js";
import { Penalties } from "../../src/hazards/penalties.js";
import { Quakes } from "../../src/hazards/quakes.js";
import type { BoardQuakeEvent, QuakePlayer } from "../../src/hazards/estimates.js";
import { PLAN } from "../delivery-fakes.js";
import { FakeBoard, FakeClock, FakeParams, TPS } from "../hazards-fakes.js";

const params = new FakeParams();
const clock = new FakeClock();
const board = new FakeBoard();
const obstacles = new ObstacleList({ params, clock });
const penalties = new Penalties({ params, clock });
const AT = (x: number, z: number): QuakePlayer => ({ x, z, fallen: false });
// Distance from the centre (250, 250): 0, 50, 70, 80, 14, 250, 70.7, 90 m.
const players: QuakePlayer[] = [AT(250, 250), AT(300, 250), AT(250, 320), AT(330, 250), AT(260, 240), AT(450, 450), AT(200, 200), AT(250, 340)];
const quakes = new Quakes({ params, clock, plan: PLAN, board, players: () => players, obstacles, penalties });

let tick = 0;
const time = () => `${(tick / TPS).toFixed(1).padStart(6)} s`;
const say = (text: string) => console.log(`${time()}  ${text}`);
const roadName = (id: number) => (id < 30 ? `h_${Math.floor(id / 5)}_${id % 5}` : `v_${Math.floor((id - 30) / 6)}_${(id - 30) % 6}`);

function until(seconds: number): void {
  while (tick < seconds * TPS) {
    tick++;
    const ended = quakes.tick();
    for (const o of obstacles.tick()) say(`road work ends on ${roadName(o.segment)}`);
    if (ended) say(`the earthquake ends (${ended.source}, strength ${ended.magnitude})`);
    for (const p of penalties.tick()) say(`player ${p.player} may stand up`);
  }
}

function show(): void {
  const q = quakes.active;
  if (!q) return say("no earthquake");
  say(`earthquake from ${q.source}: strength ${q.magnitude}, zone ${q.zone}, centre (${q.centerX}, ${q.centerZ}), radius ${q.radius} m`);
  say(`  players that fall: ${q.falls.length ? q.falls.join(", ") : "none"} (the others stay on their motorcycles)`);
  say(`  roads with road work for ${params.get("quake.road_close_s")} s: ${q.roads.map(roadName).join(", ") || "none"}`);
}

function boardEvent(e: BoardQuakeEvent): void {
  say(`board event: ${e.source}, strength ${e.magnitude}, zone ${e.zone}`);
  say(quakes.onBoardEvent(e) ? "  taken" : "  ignored: an earthquake is going on");
  show();
}

until(1);
say("admin button, strength 7, zone 4, the board is connected");
say(`  admin: ${JSON.stringify(quakes.quake(7, 4))}; vibrate command: ${JSON.stringify(board.sent[0])}`);
until(1.5);
boardEvent({ source: "motors", magnitude: 7, zone: 4, confidence: 0.9 });
until(3);
boardEvent({ source: "hand", magnitude: 10, zone: 0, confidence: 1 });
until(7);
say("a hand hit after the end: a new earthquake");
boardEvent({ source: "hand", magnitude: 2, zone: 8, confidence: 0.8 });
until(35);
say(`obstacles left: ${obstacles.items.length}`);
