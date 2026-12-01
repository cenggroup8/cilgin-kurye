// Canlı şehir: gerçek M3 kodu (rota, trafik, bot, motor fiziği, çarpışma) ortak şehir planında.
// M1 yerine yalnız paket verme ve teslim kuralı var (M3'ün testindeki m1Rules.ts ile aynı).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fromContractPoint, toContractPoint } from "../../M3-physics-traffic/src/common/coords.js";
import type { Obstacle } from "../../M3-physics-traffic/src/common/types.js";
import { colliderSurface } from "../../M3-physics-traffic/src/physics/collide/index.js";
import {
  addBike, BIKE_STAGES, COLLIDE_STAGES, createWorld, EMPTY_STAGES, stepPhysics,
} from "../../M3-physics-traffic/src/physics/index.js";
import { BotFleet } from "../../M3-physics-traffic/src/traffic/bots/index.js";
import { graphFromCityPlan } from "../../M3-physics-traffic/src/traffic/graph/cityPlan.js";
import { fromContractObstacles, heavyTrafficFromEffect, NpcTraffic, type CarHit, type ContractObstacle, type NpcCarPose } from "../../M3-physics-traffic/src/traffic/npc/index.js";
import { RoutePlanner } from "../../M3-physics-traffic/src/traffic/routes/routePlanner.js";
import { candidatePoints, DELIVERY_RADIUS_M, STOP_SPEED_MPS } from "../../M3-physics-traffic/test/traffic/bots/m1Rules.js";
import { REPO } from "../ortak/kit.js";

export const plan = JSON.parse(readFileSync(join(REPO, "contracts/city_plan.json"), "utf8"));
const DT = 1 / 30;
const CEZA_TIK = 90;
const yuvarla = (v: number) => Math.round(v * 10) / 10;
const nokta = (p: { x: number; y: number }) => { const q = toContractPoint(p); return [yuvarla(q.x), yuvarla(q.z)]; };

export interface Ayar { arac: number; aracHizi: number; yogunEtki: number; bot: number; beceri: number }
export const BASLANGIC: Ayar = { arac: 30, aracHizi: 11, yogunEtki: 0.5, bot: 4, beceri: 0.7 };

export class Sehir {
  ayar: Ayar = { ...BASLANGIC };
  engeller: ContractObstacle[] = [];
  durdu = false;
  private engelNo = 0;
  private tik = 0;
  private readonly graph = graphFromCityPlan(plan);
  private readonly teslimNoktalari = candidatePoints(plan);
  /** Rota sorgusu için: biri engelli, biri boş şehir. */
  private readonly rota = new RoutePlanner(plan);
  private readonly bosRota = new RoutePlanner(plan);
  private world = createWorld();
  private trafik!: NpcTraffic;
  private filo!: BotFleet;
  private araclar: NpcCarPose[] = [];
  private carpmalar: CarHit[] = [];
  private botlar = new Map<number, { takim: number; paket: boolean; adres: number | null; kalk: number | null; teslim: number }>();
  private sira = 0;
  private olcum = { arac: 0, ortHiz: 0, takilan: 0, rotaDegisimi: 0 };
  teslimler = 0;
  dusmeler = 0;

  constructor(private readonly olay: (metin: string, sinif?: string) => void) {
    this.kur();
  }

  kur(): void {
    this.world = createWorld();
    this.world.buildings = plan.buildings.map((b: { footprint: number[][] }) => b.footprint.map(([x, z]) => fromContractPoint(x!, z!)));
    const s = plan.world.size_m;
    this.world.bounds = { minX: 0, maxX: s, minY: -s, maxY: 0 };
    this.world.graph = this.graph;
    this.world.surfaceAt = colliderSurface(this.world);
    this.trafik = new NpcTraffic(this.graph, { seed: 396, params: { carCount: this.ayar.arac, maxSpeed: this.ayar.aracHizi, ...heavyTrafficFromEffect(this.ayar.yogunEtki) } });
    this.filo = new BotFleet(plan);
    this.botlar.clear();
    this.araclar = [];
    this.carpmalar = [];
    this.tik = this.teslimler = this.dusmeler = this.sira = 0;
    for (let i = 0; i < this.ayar.bot; i++) this.botEkle(i);
    this.engelDegisti();
  }

  private botEkle(no: number): void {
    const takim = no % 4;
    const depo = plan.stores[takim].pickup;
    const p = fromContractPoint(depo.x, depo.z + (no >= 4 ? 5 : 0));
    // Köşedeki depodan şehrin içine doğru bakar.
    addBike(this.world, no, { x: p.x, y: p.y, heading: depo.x < 250 ? 0 : Math.PI });
    this.filo.addBot(no, takim, { skill: this.ayar.beceri, seed: no + 1 });
    this.botlar.set(no, { takim, paket: false, adres: null, kalk: null, teslim: 0 });
  }

  ayarla(yeni: Partial<Ayar>): void {
    const botDegisti = yeni.bot !== undefined && yeni.bot !== this.ayar.bot;
    Object.assign(this.ayar, yeni);
    if (botDegisti) return this.kur();
    for (const b of this.filo.bots.values()) b.setSkill(this.ayar.beceri);
  }

  engelKoy(type: ContractObstacle["type"], segment: number, pos: number): void {
    // Şerit 0 = bütün yol.
    this.engeller.push({ id: ++this.engelNo, type, segment, lane: 0, pos: type === "road_work" ? 0.5 : pos });
    this.engelDegisti();
  }
  engelSil(segment: number): boolean {
    const n = this.engeller.length;
    this.engeller = this.engeller.filter((e) => e.segment !== segment);
    this.engelDegisti();
    return this.engeller.length < n;
  }
  engelTemizle(): void { this.engeller = []; this.engelDegisti(); }

  private m3Engeller(): Obstacle[] { return fromContractObstacles(this.engeller, this.graph); }

  // Rota yalnız engel listesi değişince yeniden hesaplanır (her tikte yol hızı verilmez).
  private engelDegisti(): void {
    const e = this.m3Engeller();
    this.rota.update(e);
    this.filo.update(e);
  }

  /** Takım deposundan teslimat adresine rota: gerçek RoutePlanner. */
  rotaBul(takim: number, aday: number) {
    const dugum = plan.stores[takim].node;
    const yol = this.rota.routeToCandidate(dugum, aday);
    const bos = this.bosRota.routeToCandidate(dugum, aday);
    const c = plan.delivery_candidates.find((x: { id: number }) => x.id === aday);
    const noktalar: number[][] = [];
    if (yol) {
      noktalar.push(nokta(this.graph.nodes[dugum]!));
      yol.edgeIds.forEach((id, i) => {
        const e = this.graph.edges[id]!;
        const a = this.graph.nodes[e.from]!, b = this.graph.nodes[e.to]!;
        if (i < yol.edgeIds.length - 1) return void noktalar.push(nokta(b));
        // Son yolda yalnız adrese kadar.
        const ileri = this.graph.roads[e.roadId]!.a === e.from;
        const t = ileri ? c.t : 1 - c.t;
        noktalar.push(nokta({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
      });
    }
    return {
      takim, aday, sure: yol?.seconds ?? null, bosSure: bos?.seconds ?? null,
      yollar: yol ? yol.edgeIds.map((id) => this.graph.edges[id]!.roadId) : [],
      noktalar,
    };
  }

  adim(): void {
    if (this.durdu) return;
    this.tik++;
    const motorlar = [...this.world.bikes.values()].sort((a, b) => a.id - b.id);
    const engeller = this.m3Engeller();
    const t = this.trafik.step({
      dt: DT,
      players: motorlar.map((b) => ({ id: b.id, x: b.x, y: b.y, heading: b.heading, speed: b.speed, fallen: b.fallen })),
      obstacles: engeller, carHits: this.carpmalar,
      params: { carCount: this.ayar.arac, maxSpeed: this.ayar.aracHizi, ...heavyTrafficFromEffect(this.ayar.yogunEtki) },
    });
    this.araclar = t.cars;
    const kalkanlar: number[] = [];
    const girdiler = motorlar.map((b) => {
      const d = this.botlar.get(b.id)!;
      if (d.kalk !== null && this.tik >= d.kalk) { kalkanlar.push(b.id); d.kalk = null; }
      const yakin = [
        ...this.araclar.filter((c) => Math.hypot(c.x - b.x, c.y - b.y) < 30).map((c) => ({ x: c.x, y: c.y, speed: c.speed, length: c.length })),
        ...motorlar.filter((o) => o.id !== b.id && Math.hypot(o.x - b.x, o.y - b.y) < 20).map((o) => ({ x: o.x, y: o.y, speed: o.speed })),
      ];
      const kontrol = this.filo.bots.get(b.id)!.tick({ pose: b, carrying: d.paket, delivery: d.adres, neighbours: yakin }, DT);
      return { player: b.id, speedFactor: 1, control: kontrol };
    });
    const f = stepPhysics(this.world, { tick: this.tik, dt: DT, bikes: girdiler, obstacles: engeller, npcCars: this.araclar, quake: null, fall: [], standUp: kalkanlar },
      { ...EMPTY_STAGES, ...BIKE_STAGES, ...COLLIDE_STAGES });
    this.carpmalar = f.carHits;
    for (const e of f.events) {
      if (e.kind !== "fall") continue;
      const d = this.botlar.get(e.player)!;
      if (d.kalk !== null) continue;
      d.kalk = this.tik + CEZA_TIK;
      this.dusmeler++;
      this.olay(`Bot ${e.player} düştü (${NEYE[e.cause]}, ${e.impactSpeed.toFixed(1)} m/s); 3 s sonra kalkacak`, "hata");
    }
    for (const b of this.world.bikes.values()) {
      const d = this.botlar.get(b.id)!;
      if (b.fallen) continue;
      if (!d.paket) {
        const depo = plan.stores[d.takim].pickup;
        const p = fromContractPoint(depo.x, depo.z);
        if (Math.hypot(b.x - p.x, b.y - p.y) <= depo.radius_m) {
          const adaylar = [...this.teslimNoktalari.keys()];
          d.adres = adaylar[(++this.sira * 17) % adaylar.length]!;
          d.paket = true;
          this.olay(`Bot ${b.id} depodan paket aldı → adres ${d.adres}`);
        }
      } else {
        const p = this.teslimNoktalari.get(d.adres!)!;
        if (Math.hypot(b.x - p.x, b.y - p.y) <= DELIVERY_RADIUS_M && b.speed < STOP_SPEED_MPS) {
          this.olay(`Bot ${b.id} teslim etti (adres ${d.adres})`, "iyi");
          d.paket = false;
          d.adres = null;
          d.teslim++;
          this.teslimler++;
        }
      }
    }
    this.olcum = { arac: t.metrics.carCount, ortHiz: t.metrics.meanSpeed * 3.6, takilan: t.metrics.stuckRemovals, rotaDegisimi: this.filo.routeChanges() };
  }

  durum() {
    return {
      durdu: this.durdu, ayar: this.ayar, engeller: this.engeller,
      sure: Math.floor(this.tik / 30),
      araclar: this.araclar.map((c) => [...nokta(c), yuvarla(c.heading), c.state === "driving" ? (c.speed < 0.5 ? 1 : 0) : 2]),
      botlar: [...this.world.bikes.values()].map((b) => {
        const d = this.botlar.get(b.id)!;
        const bot = this.filo.bots.get(b.id)!;
        const yol = bot.currentPath;
        const iz: number[][] = [];
        if (yol) {
          const bas = yol.project(b, 0).s;
          for (let s = bas; s < yol.length; s += 6) iz.push(nokta(yol.at(s)));
          iz.push(nokta(yol.at(yol.length)));
        }
        const hedef = d.adres === null ? null : nokta(this.teslimNoktalari.get(d.adres)!);
        return { no: b.id, takim: d.takim, xz: nokta(b), hiz: yuvarla(b.speed * 3.6), dustu: b.fallen, paket: d.paket, adres: d.adres, asama: bot.phase, teslim: d.teslim, rotaDegisimi: bot.routeChanges, iz, hedef };
      }),
      olcum: { ...this.olcum, teslim: this.teslimler, dusme: this.dusmeler },
    };
  }
}
const NEYE: Record<string, string> = { building: "bina", wall: "dış duvar", barrier: "yol çalışması bariyeri", obstacle: "engel", npc: "araç", bike: "başka motor" };
