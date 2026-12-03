import assert from "node:assert/strict";
import { test } from "node:test";
import { Red, senaryoMotoru } from "./senaryo.ts";

test("async scenario reports editable A/B outputs and repeats A", async () => {
  const girdiler = [];
  const motor = senaryoMotoru([{
    id: "ornek", ad: "Örnek", parca: "Demo", soru: "Sonuç nedir?", sahte: [],
    alanlar: [{ ad: "girdi", etiket: "Girdi", a: 1, b: 2 }],
    async calistir(_, { girdi }) {
      await Promise.resolve();
      girdiler.push(girdi);
      if (girdi < 0) throw new Red("Girdi negatif");
      return { ciktilar: [["Sonuç", String(girdi * 2)]], gunluk: ["Ölçüm"], ozet: "Ölçüm" };
    },
  }]);

  const sonuc = await motor.calistir(undefined, "ornek", { girdi: "3" }, { girdi: "-1" });
  assert.equal(sonuc.ok, true);
  assert.equal(sonuc.tekrar, true);
  assert.deepEqual(girdiler, [3, -1, 3]);
  assert.deepEqual(sonuc.ciktilar, [{ ad: "Sonuç", a: "6", b: "reddedildi: Girdi negatif" }]);
  assert.equal((await motor.calistir(undefined, "ornek", { girdi: "" })).ok, false);
});
