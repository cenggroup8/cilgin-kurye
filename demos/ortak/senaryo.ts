// Senaryo motoru: aynı senaryo iki kez çalışır (A ve B), yalnız girdi farklıdır.
// Modüle ait hiçbir kural burada yoktur; senaryolar modülün kendi klasöründedir (senaryolar.ts).
import { githubKaynak } from "./kaynak.ts";
export { githubKaynak } from "./kaynak.ts";

export type Girdi = Record<string, number>;
export interface Alan { ad: string; etiket: string; a: number; b: number; kaynak: string }
export interface Sonuc { ciktilar: [ad: string, deger: string, kaynak: string][]; gunluk: string[]; ozet: string }
export interface Senaryo<B> {
  id: string;
  ad: string;
  parca: string;
  soru: string;
  sahte: string[];
  alanlar: Alan[];
  calistir(baglam: B, g: Girdi): Sonuc | Promise<Sonuc>;
}

/** Girdi modülün kendi kontrolünden geçmezse senaryo burada durur; bu da bir çıktıdır. */
export class Red extends Error {}

export const sn = (s: number) => `${s.toFixed(1)} s`;
/** Terminal satırları: `[  zaman] GİRDİ/ÇIKTI metin`. */
export function yazici(tikHizi = 30) {
  const gunluk: string[] = [];
  return { gunluk, yaz: (tik: number, metin: string) => gunluk.push(`[${sn(tik / tikHizi).padStart(7)}] ${metin}`) };
}

export function senaryoMotoru<B>(senaryolar: Senaryo<B>[]) {
  const kos = async (s: Senaryo<B>, baglam: B, g: Girdi): Promise<Sonuc> => {
    try {
      return await s.calistir(baglam, g);
    } catch (e) {
      if (!(e instanceof Red)) throw e;
      const kaynak = githubKaynak("demos/ortak/senaryo.ts", "const kos = async (");
      return { gunluk: [`REDDEDİLDİ  ${e.message}`], ciktilar: [["Sonuç", `reddedildi: ${e.message}`, kaynak]], ozet: `reddedildi: ${e.message}` };
    }
  };
  return {
    liste: () => ({ senaryolar: senaryolar.map(({ calistir: _, ...s }) => s) }),
    async calistir(baglam: B, id: string, a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined) {
      const s = senaryolar.find((x) => x.id === id);
      if (!s) return { ok: false, error: "böyle bir senaryo yok" };
      const oku = (x: Record<string, unknown> | undefined, k: "a" | "b"): Girdi =>
        Object.fromEntries(s.alanlar.map((f) => {
          const v = x?.[f.ad];
          return [f.ad, v === undefined ? f[k] : v === "" || v === null ? NaN : Number(v)];
        }));
      const ga = oku(a, "a"), gb = oku(b, "b");
      if ([...Object.values(ga), ...Object.values(gb)].some((v) => !Number.isFinite(v))) return { ok: false, error: "bütün girdiler sayı olmalı" };
      const ra = await kos(s, baglam, ga), rb = await kos(s, baglam, gb);
      // Belirlenimcilik: aynı girdiyle ikinci koşu birebir aynı olmalı.
      const tekrar = JSON.stringify(await kos(s, baglam, ga)) === JSON.stringify(ra);
      const kaynaklar = new Map([...ra.ciktilar, ...rb.ciktilar].map(([ad, , kaynak]) => [ad, kaynak]));
      const deger = (r: Sonuc, ad: string) => r.ciktilar.find(([x]) => x === ad)?.[1] ?? "–";
      return {
        ok: true,
        girdiler: s.alanlar.map((f) => ({ ad: f.etiket, a: String(ga[f.ad]), b: String(gb[f.ad]), kaynak: f.kaynak })),
        ciktilar: [...kaynaklar].map(([ad, kaynak]) => ({ ad, a: deger(ra, ad), b: deger(rb, ad), kaynak })),
        gunluk: { a: ra.gunluk, b: rb.gunluk },
        ozet: { a: ra.ozet, b: rb.ozet },
        tekrar,
      };
    },
  };
}

export function sayi(deger: number, min: number, max: number, tam = false): number {
  if (deger < min || deger > max || (tam && !Number.isInteger(deger))) {
    throw new Red(`Girdi ${min}–${max} arasında ${tam ? "bir tam sayı " : ""}olmalı.`);
  }
  return deger;
}

export function olcum(
  girdi: string,
  adimlar: string[],
  cikti: Record<string, [deger: string | number, kaynak: string]>,
  ozet: string,
): Sonuc {
  const { gunluk, yaz } = yazici();
  const ciktilar: Sonuc["ciktilar"] = Object.entries(cikti).map(([ad, [deger, kaynak]]) => [ad, String(deger), kaynak]);
  yaz(0, `GİRDİ  ${girdi}`);
  for (const adim of adimlar) yaz(0, adim);
  for (const [ad, deger] of ciktilar) yaz(0, `ÇIKTI  ${ad}: ${deger}`);
  return { ciktilar, gunluk, ozet };
}
