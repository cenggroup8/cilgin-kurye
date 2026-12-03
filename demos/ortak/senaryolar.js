// "5 senaryo" sekmesi (bütün demolar için ortak). Hesap yapmaz: girdiyi sunucuya yollar, gerçek modülün sonucunu gösterir.
import { el, eylem } from "./ortak.js";

/** Bölümü `kutu` içine kurar. Dönen `gec(yon)` önceki / sonraki senaryoya geçer; uçtaysa false döner. */
export function senaryolarKur(kutu) {
  let senaryolar = [], secili = 0, kutular = { a: {}, b: {} };

  const secici = el("div", { class: "secici" });
  const ad = el("h2", {}), soru = el("p", { class: "alt" });
  const sahte = el("ul", { class: "sahtevri" });
  const girdiler = el("tbody", {}), ciktilar = el("tbody", {});
  const soyle = el("div", { class: "soyle" });
  const termA = el("div", { class: "terminal" }), termB = el("div", { class: "terminal" });
  const uyari = el("div", { class: "senaryouyari", hidden: "" });
  const tablo = (ilk, govde) => el("table", { class: "fark" },
    el("thead", {}, el("tr", {}, el("th", {}, ilk), el("th", {}, "Koşu A"), el("th", {}, "Koşu B"))), govde);
  const sonuc = el("div", { class: "sonuc", hidden: "" },
    el("section", { class: "kart" }, el("h3", {}, "Çıktılar — sarı satırlar değişenler"), tablo("Çıktı", ciktilar)),
    soyle,
    el("div", { class: "terminaller" }, termA, termB));
  kutu.append(secici, el("div", {}, ad, soru),
    el("section", { class: "kart" }, el("h3", {}, "Sahte (mock) veri"), sahte),
    el("section", { class: "kart" }, el("h3", {}, "Girdiler — istediğiniz değeri değiştirin"), tablo("Girdi", girdiler),
      el("div", { class: "calistir" },
        el("button", { class: "buyukdugme ana", onclick: () => calistir() }, "▶ İki koşuyu çalıştır"),
        el("button", { class: "buyukdugme", onclick: () => sec(secili) }, "Başlangıç değerleri"))),
    sonuc, uyari);

  function farkiBoya() {
    for (const tr of girdiler.children) {
      const [a, b] = tr.querySelectorAll("input");
      tr.classList.toggle("degisti", Number(a.value) !== Number(b.value));
    }
    sonuc.hidden = true;
  }

  function sec(i) {
    secili = i;
    const s = senaryolar[i];
    [...secici.children].forEach((d, j) => d.classList.toggle("secili", i === j));
    ad.textContent = s.ad;
    soru.textContent = `${s.parca} · ${s.soru}`;
    sahte.replaceChildren(...s.sahte.map((m) => el("li", {}, m)));
    kutular = { a: {}, b: {} };
    girdiler.replaceChildren(...s.alanlar.map((f) => {
      const giris = (k) => (kutular[k][f.ad] = el("input", {
        type: "number", step: "any", value: String(f[k]), "aria-label": `${f.etiket}, koşu ${k.toUpperCase()}`,
        oninput: farkiBoya, onkeydown: (e) => e.key === "Enter" && calistir(),
      }));
      return el("tr", {}, el("td", {}, f.etiket), el("td", {}, giris("a")), el("td", {}, giris("b")));
    }));
    farkiBoya();
    uyari.hidden = true;
  }

  function terminal(yer, baslik, satirlar) {
    const sinif = (m) => (m.startsWith("REDDEDİLDİ") ? "r" : m.includes("] GİRDİ") ? "g" : m.includes("] ÇIKTI") ? "c" : "");
    yer.replaceChildren(el("b", {}, `$ ${baslik}`), ...satirlar.map((m) => el("div", { class: sinif(m) }, m)));
    yer.scrollTop = 0;
  }

  async function calistir() {
    const s = senaryolar[secili];
    const oku = (k) => Object.fromEntries(Object.entries(kutular[k]).map(([isim, i]) => [isim, i.value]));
    const r = await eylem("senaryo", { id: s.id, a: oku("a"), b: oku("b") }).catch(() => ({ ok: false, error: "demo kapalı" }));
    if (senaryolar[secili] !== s) return;
    uyari.hidden = r.ok;
    sonuc.hidden = !r.ok;
    if (!r.ok) return void (uyari.textContent = r.error);
    ciktilar.replaceChildren(...r.ciktilar.map((c) => el("tr", { class: c.a !== c.b ? "degisti" : "" }, el("td", {}, c.ad), el("td", {}, c.a), el("td", {}, c.b))));
    const degisen = r.girdiler.filter((g) => g.a !== g.b).map((g) => `${g.ad}: ${g.a} → ${g.b}`);
    const fark = r.ciktilar.filter((c) => c.a !== c.b).map((c) => c.ad);
    soyle.replaceChildren(
      el("p", {}, el("b", {}, "Değişen girdi: "), degisen.join("; ") || "yok"),
      el("p", {}, el("b", {}, "Değişen çıktılar: "), fark.join(", ") || "yok"),
      el("p", {}, el("b", {}, "A: "), r.ozet.a),
      el("p", {}, el("b", {}, "B: "), r.ozet.b),
      el("p", {}, r.tekrar ? "✔ A koşusu ikinci kez çalıştırıldı: sonuç birebir aynı. Fark yalnız girdiden geliyor." : "✘ Aynı girdiyle sonuç farklı çıktı."));
    terminal(termA, `koşu A · ${s.id}`, r.gunluk.a);
    terminal(termB, `koşu B · ${s.id}`, r.gunluk.b);
  }

  eylem("senaryoListe").then((cevap) => {
    senaryolar = cevap.senaryolar;
    secici.replaceChildren(...senaryolar.map((s, i) => el("button", { onclick: () => sec(i) }, s.ad)));
    sec(0);
  });

  return {
    gec(yon) {
      const i = secili + yon;
      if (i < 0 || i >= senaryolar.length) return false;
      sec(i);
      return true;
    },
  };
}
