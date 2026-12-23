import assert from "node:assert/strict";
import { test } from "node:test";
import { kaynakSatiri } from "./kaynak.ts";
import { githubKaynak, Red, senaryoMotoru } from "./senaryo.ts";

test("a GitHub source reference follows the definition when its line changes", () => {
  const tanim = "export function zoneCenter(";
  const kaynak = new URL(githubKaynak("src/quakes.ts", tanim), "http://localhost");
  assert.equal(kaynak.searchParams.get("tanim"), tanim);
  const kod = "export function zoneCenter(zone: number) {\n  return zone;\n}";
  assert.equal(kaynakSatiri(kod, tanim), 1);
  assert.equal(kaynakSatiri(`// New version\n\n${kod}`, tanim), 3);
  assert.equal(kaynakSatiri(kod.replace("zoneCenter", "newName"), tanim), undefined);
  assert.equal(kaynakSatiri(`${kod}\n${kod}`, tanim), undefined);
});

test("async scenario reports editable A/B outputs and repeats A", async () => {
  const girdiler = [];
  const girdiKaynagi = githubKaynak("demos/ortak/senaryo.ts", "export function sayi(");
  const ciktiKaynagi = githubKaynak("demos/ortak/senaryo.ts", "export function olcum(");
  const motor = senaryoMotoru([{
    id: "ornek", ad: "Örnek", parca: "Demo", soru: "Sonuç nedir?", sahte: [],
    alanlar: [{ ad: "girdi", etiket: "Girdi", a: 1, b: 2, kaynak: girdiKaynagi }],
    async calistir(_, { girdi }) {
      await Promise.resolve();
      girdiler.push(girdi);
      if (girdi < 0) throw new Red("Girdi negatif");
      return { ciktilar: [["Ölçüm", String(girdi * 2), ciktiKaynagi]], gunluk: ["Ölçüm"], ozet: "Ölçüm" };
    },
  }]);

  const sonuc = await motor.calistir(undefined, "ornek", { girdi: "3" }, { girdi: "-1" });
  assert.equal(sonuc.ok, true);
  assert.equal(sonuc.tekrar, true);
  assert.deepEqual(girdiler, [3, -1, 3]);
  assert.equal(motor.liste().senaryolar[0].alanlar[0].kaynak, girdiKaynagi);
  assert.deepEqual(sonuc.girdiler, [{ ad: "Girdi", a: "3", b: "-1", kaynak: girdiKaynagi }]);
  assert.deepEqual(sonuc.ciktilar, [
    { ad: "Ölçüm", a: "6", b: "–", kaynak: ciktiKaynagi },
    { ad: "Sonuç", a: "–", b: "reddedildi: Girdi negatif", kaynak: githubKaynak("demos/ortak/senaryo.ts", "const kos = async (") },
  ]);
  assert.equal((await motor.calistir(undefined, "ornek", { girdi: "" })).ok, false);
});
