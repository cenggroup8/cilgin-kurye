// 5 senaryo sayfası (bütün demolar için ortak). Hesap yapmaz: girdiyi sunucuya yollar, gerçek modülün sonucunu gösterir.
import { $, bilgiAl, el, eylem } from "./ortak.js";

const { tanim } = await bilgiAl();
$("kodrozet").textContent = tanim.kod;
$("geri").textContent = `← ${tanim.kod} demosu`;
document.title = `${tanim.kod} · 5 senaryo`;
const { senaryolar } = await eylem("senaryoListe");
let secili = 0;
let kutular = { a: {}, b: {} };

const maddeler = senaryolar.map((s, i) => {
  const li = el("li", { onclick: () => sec(i) }, s.ad);
  $("liste").append(li);
  return li;
});

function farkiBoya() {
  for (const tr of $("girdiler").children) {
    const [a, b] = tr.querySelectorAll("input");
    tr.classList.toggle("degisti", Number(a.value) !== Number(b.value));
  }
  $("sonuc").hidden = true;
}

function sec(i) {
  secili = i;
  const s = senaryolar[i];
  history.replaceState(null, "", `#${i + 1}`);
  maddeler.forEach((li, j) => li.classList.toggle("secili", i === j));
  $("ad").textContent = s.ad;
  $("soru").textContent = `${s.parca} · ${s.soru}`;
  $("sahte").replaceChildren(...s.sahte.map((m) => el("li", {}, m)));
  kutular = { a: {}, b: {} };
  $("girdiler").replaceChildren(...s.alanlar.map((f) => {
    const kutu = (k) => (kutular[k][f.ad] = el("input", {
      type: "number", step: "any", value: String(f[k]), "aria-label": `${f.etiket}, koşu ${k.toUpperCase()}`,
      oninput: farkiBoya, onkeydown: (e) => e.key === "Enter" && calistir(),
    }));
    return el("tr", {}, el("td", {}, f.etiket), el("td", {}, kutu("a")), el("td", {}, kutu("b")));
  }));
  farkiBoya();
  $("uyari").hidden = true;
}

function terminal(kutu, baslik, satirlar) {
  const sinif = (m) => (m.startsWith("REDDEDİLDİ") ? "r" : m.includes("] GİRDİ") ? "g" : m.includes("] ÇIKTI") ? "c" : "");
  kutu.replaceChildren(el("b", {}, `$ ${baslik}`), ...satirlar.map((m) => el("div", { class: sinif(m) }, m)));
  kutu.scrollTop = 0;
}

async function calistir() {
  const s = senaryolar[secili];
  const oku = (k) => Object.fromEntries(Object.entries(kutular[k]).map(([ad, i]) => [ad, i.value]));
  const r = await eylem("senaryo", { id: s.id, a: oku("a"), b: oku("b") }).catch(() => ({ ok: false, error: "demo kapalı" }));
  if (senaryolar[secili] !== s) return;
  $("uyari").hidden = r.ok;
  $("sonuc").hidden = !r.ok;
  if (!r.ok) return void ($("uyari").textContent = r.error);
  $("ciktilar").replaceChildren(...r.ciktilar.map((c) => el("tr", { class: c.a !== c.b ? "degisti" : "" }, el("td", {}, c.ad), el("td", {}, c.a), el("td", {}, c.b))));
  const degisen = r.girdiler.filter((g) => g.a !== g.b).map((g) => `${g.ad}: ${g.a} → ${g.b}`);
  const fark = r.ciktilar.filter((c) => c.a !== c.b).map((c) => c.ad);
  $("soyle").replaceChildren(
    el("p", {}, el("b", {}, "Değişen girdi: "), degisen.join("; ") || "yok"),
    el("p", {}, el("b", {}, "Değişen çıktılar: "), fark.join(", ") || "yok"),
    el("p", {}, el("b", {}, "A: "), r.ozet.a),
    el("p", {}, el("b", {}, "B: "), r.ozet.b),
    el("p", {}, r.tekrar ? "✔ A koşusu ikinci kez çalıştırıldı: sonuç birebir aynı. Fark yalnız girdiden geliyor." : "✘ Aynı girdiyle sonuç farklı çıktı."));
  terminal($("termA"), `koşu A · ${s.id}`, r.gunluk.a);
  terminal($("termB"), `koşu B · ${s.id}`, r.gunluk.b);
}

$("calistir").onclick = calistir;
$("varsayilan").onclick = () => sec(secili);
// Sunum kumandası: PageDown / PageUp senaryo değiştirir.
window.addEventListener("keydown", (e) => {
  if (e.key !== "PageDown" && e.key !== "PageUp") return;
  e.preventDefault();
  sec(Math.max(0, Math.min(senaryolar.length - 1, secili + (e.key === "PageDown" ? 1 : -1))));
});
sec(Math.max(0, Math.min(senaryolar.length - 1, Number(location.hash.slice(1)) - 1 || 0)));
