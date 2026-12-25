// Her ayarın "neyi değiştirir?" grafiği gerçek M1 koduyla hatasız çizilir.
// Çalıştırma (repo kökünden): node --import ./demos/node_modules/tsx/dist/loader.mjs --test demos/m1/etki.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PARAMS } from "../../M1-game-server/src/admin/param-list.ts";
import { ParamRegistry } from "../../M1-game-server/src/admin/params.ts";
import { etkiHesapla } from "./etki.ts";

const plan = JSON.parse(readFileSync(new URL("../../contracts/city_plan.json", import.meta.url), "utf8"));
const params = new ParamRegistry(PARAMS);
const etki = (ad, deger) => etkiHesapla(plan, (x) => params.get(x), ad, deger, 2);

test("bütün ayarların grafiği en küçük ve en büyük değerde hatasız hesaplanır", () => {
  const hatalar = [];
  for (const p of PARAMS) {
    for (const deger of [p.min, p.max]) {
      try { etki(p.name, deger); } catch (e) { hatalar.push(`${p.name}=${deger}: ${e.message}`); }
    }
  }
  assert.deepEqual(hatalar, []);
});

test("deprem süresi grafiği ayarın kendisini gösterir", () => {
  const e = etki("quake.duration_s", 25);
  assert.equal(e.simdi, params.get("quake.duration_s"));
  assert.equal(e.yeni, 25);
});

test("yol kapanma grafiği ayarla birlikte büyür", () => {
  const simdi = params.get("quake.road_close_s");
  const e = etki("quake.road_close_s", simdi * 2);
  // Her yol ayarın 0,5 ile 1,5 katı arasında kapalı kalır; ortalama ayara yakındır.
  assert.ok(e.simdi > simdi * 0.8 && e.simdi < simdi * 1.2, `şimdi ${e.simdi}`);
  assert.ok(Math.abs(e.yeni - 2 * e.simdi) < 0.2, `yeni ${e.yeni}`);
});
