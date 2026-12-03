// Sunum iskeleti: iki sekme (Tanıtım, Demo). Demoda sıra yoktur.
import { senaryolarKur } from "./senaryolar.js";

export const el = (tag, ozellik = {}, ...cocuk) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(ozellik)) {
    if (k.startsWith("on")) e[k] = v;
    else if (k === "class") e.className = v;
    else e.setAttribute(k, v);
  }
  e.append(...cocuk.filter((c) => c !== null && c !== undefined && c !== false));
  return e;
};
export const $ = (id) => document.getElementById(id);

export function kaynakEtiketi(ad, href) {
  return el("span", { class: "kaynak-etiketi" }, el("span", {}, ad),
    el("a", {
      class: "kaynak", href, target: "_blank", rel: "noopener noreferrer",
      "aria-label": `GitHub’da aç — ${ad} (yeni sekme)`,
    }, "GitHub’da aç", el("span", { "aria-hidden": "true" }, " ↗")));
}

export async function eylem(ad, veri = {}) {
  const r = await fetch(`/action/${ad}`, { method: "POST", body: JSON.stringify(veri) });
  return r.json();
}

const dinleyiciler = {};
export const dinle = (tur, fn) => (dinleyiciler[tur] ??= []).push(fn);

/** Demo sekmesinin üstündeki "Son işlem" şeridi. */
export const sunum = { girdi() {}, cikti() {} };

export const bilgiAl = async () => (await fetch("/info")).json();

/** İki satırlı serbest düğme: ne yaptığı ve (küçük) verdiği girdi / beklenen sonuç. */
export function dugme(ad, alt, tikla, tur = "") {
  return el("button", { class: `islem ${tur}`, onclick: () => { sunum.girdi(ad); tikla(); } }, el("b", {}, ad), alt ? el("small", {}, alt) : null);
}
export function grup(ad, ...icerik) {
  return el("div", { class: "grup" }, el("h4", {}, ad), el("div", { class: "grupic" }, ...icerik));
}

/** Sade olay akışı: en yeni üstte. */
export function akisEkle(kutu, metin, sinif = "", sinir = 6) {
  kutu.prepend(el("li", { class: sinif }, metin));
  while (kutu.children.length > sinir) kutu.lastChild.remove();
}

/**
 * Demo sekmesi serbesttir: sıra yoktur, her kategorideki her düğme her an kullanılabilir.
 * kategoriler: { ad, aciklama, goster: ["görünüm adı"] }
 * secenek.senaryolar: sol listenin sonuna "5 senaryo" sekmesi eklenir.
 */
export function sunumKur(bilgi, kategoriler, secenek = {}) {
  const t = bilgi.tanim;
  document.title = `${t.kod} · ${t.baslik}`;
  const gorunumler = $("gorunumler");
  let no = 0, sekme = "tanitim";

  // ---------- Tanıtım ----------
  const isiklar = {};
  const madde = (s) => {
    const isik = el("i", { class: "isik" });
    if (s.key) (isiklar[s.key] ??= []).push(isik);
    return el("li", {}, el("div", {}, el("b", {}, s.veri), el("span", {}, s.kimden)), s.key ? isik : null);
  };
  const tanitim = el("section", { class: "pano tanitim" },
    el("p", { class: "ozet" }, t.ozet),
    el("div", { class: "akis" },
      el("div", { class: "sutun girdi" }, el("h2", {}, "Girdiler"), el("ul", {}, ...t.girdiler.map(madde))),
      el("div", { class: "ok" }, "→"),
      el("div", { class: "modul" }, el("strong", {}, t.kod), el("span", {}, t.baslik)),
      el("div", { class: "ok" }, "→"),
      el("div", { class: "sutun cikti" }, el("h2", {}, "Çıktılar"), el("ul", {}, ...t.ciktilar.map(madde)))),
    el("p", { class: "sahte" }, el("b", {}, "Bu demoda: "), t.sahte),
    el("button", { class: "buyukdugme ana", onclick: () => sekmeAc("demo") }, "Demoya geç →"));

  // ---------- Demo: kategoriler ----------
  const liste = el("ul", { class: "kategoriler" });
  const baslikYeri = el("div", {});
  // Son verilen girdi ve ondan sonra gelen çıktı.
  const sonGirdi = el("span", {}, "Henüz bir girdi verilmedi.");
  const sonCikti = el("span", {}, "–");
  const sonKutu = el("div", { class: "sonislem", ...(secenek.sonIslem ? {} : { hidden: "" }) },
    el("div", { class: "g" }, el("b", {}, "Verilen girdi"), sonGirdi), el("span", { class: "okk" }, "→"),
    el("div", { class: "c" }, el("b", {}, "Modülün çıktısı"), sonCikti));
  const demo = el("section", { class: `pano demo ${secenek.genis ? "genis" : ""}` },
    el("aside", {}, liste),
    el("div", { class: "sahne" }, sonKutu, baslikYeri, gorunumler));
  gorunumler.hidden = false;

  let senaryo = null;
  if (secenek.senaryolar) {
    const bolum = el("div", { class: "senaryolar", "data-g": "senaryolar" });
    gorunumler.append(bolum);
    senaryo = senaryolarKur(bolum);
    kategoriler = [...kategoriler, { ad: "5 senaryo", aciklama: "Girdiyi değiştirin, iki koşunun çıktısını karşılaştırın. Çalışan demoya dokunmaz.", goster: ["senaryolar"] }];
  }

  const maddeler = kategoriler.map((k, i) => {
    const li = el("li", { onclick: () => git(i) }, k.ad);
    liste.append(li);
    return li;
  });
  if (kategoriler.length < 2) demo.classList.add("tek");

  function git(i) {
    no = Math.max(0, Math.min(kategoriler.length - 1, i || 0));
    const k = kategoriler[no];
    history.replaceState(null, "", `#demo/${no + 1}`);
    maddeler.forEach((li, j) => li.classList.toggle("secili", j === no));
    baslikYeri.replaceChildren(...(k.aciklama ? [el("div", { class: "katbas" }, el("h2", {}, k.ad), el("p", {}, k.aciklama))] : []));
    for (const g of gorunumler.children) g.hidden = !k.goster?.includes(g.dataset.g);
    // Senaryolar canlı demodan ayrıdır: "Son işlem" şeridi orada görünmez.
    sonKutu.hidden = !secenek.sonIslem || k.goster.includes("senaryolar");
    secenek.secildi?.(k.ad);
  }

  let ciktiAcik = 0;
  sunum.girdi = (metin) => {
    sonGirdi.textContent = metin;
    sonCikti.textContent = "bekleniyor…";
    sonCikti.className = "";
    ciktiAcik = Date.now() + 3500;
    sonKutu.classList.remove("yeni");
    void sonKutu.offsetWidth;
    sonKutu.classList.add("yeni");
  };
  /** Yalnız bir girdiden hemen sonra gelen ilk cevaplar şeride yazılır. */
  sunum.cikti = (metin, sinif = "") => {
    if (Date.now() > ciktiAcik) return;
    const parca = el("span", { class: `parca ${sinif}` }, metin);
    if (sonCikti.textContent === "bekleniyor…") sonCikti.replaceChildren(parca);
    else if (sonCikti.children.length < 3) sonCikti.append(parca);
  };

  // ---------- üst çubuk ----------
  const panolar = { tanitim, demo };
  const ADLAR = { tanitim: "Tanıtım", demo: "Demo" };
  const sekmeler = Object.keys(panolar).map((k) => el("button", { onclick: () => sekmeAc(k) }, ADLAR[k]));
  function sekmeAc(k, adim) {
    sekme = k;
    Object.entries(panolar).forEach(([ad, p]) => (p.hidden = ad !== k));
    sekmeler.forEach((b, i) => b.classList.toggle("secili", Object.keys(panolar)[i] === k));
    if (k === "demo") git(adim ?? no);
    else history.replaceState(null, "", `#${k}`);
    window.scrollTo(0, 0);
  }

  const kopuk = el("div", { class: "kopuk", hidden: "" }, "Demo kapalı. Başlatıcı penceresini kontrol edin.");
  document.body.prepend(
    el("header", {}, el("span", { class: "kodrozet" }, t.kod), el("h1", {}, t.baslik), el("nav", {}, ...sekmeler)),
    kopuk, el("main", {}, tanitim, demo));

  // Başlığın yüksekliği ekran genişliğine göre değişir; yapışkan şerit onun altında durmalı.
  if (window.ResizeObserver) {
    const ust = document.querySelector("header");
    new ResizeObserver(() => document.documentElement.style.setProperty("--ust", `${ust.offsetHeight}px`)).observe(ust);
  }

  // Sunum kumandası: PageDown / PageUp kategori değiştirir.
  window.addEventListener("keydown", (e) => {
    if (sekme !== "demo" || (e.key !== "PageDown" && e.key !== "PageUp")) return;
    e.preventDefault();
    const yon = e.key === "PageDown" ? 1 : -1;
    // Senaryo sekmesinde kumanda önce senaryolar arasında gezer.
    if (kategoriler[no].goster.includes("senaryolar") && senaryo.gec(yon)) return;
    git(no + yon);
  });

  const zaman = {}, sonSayi = {};
  dinle("sayac", (s) => {
    for (const [k, v] of Object.entries(s)) {
      if (sonSayi[k] !== v.n) zaman[k] = Date.now();
      sonSayi[k] = v.n;
    }
    for (const [k, hepsi] of Object.entries(isiklar)) for (const i of hepsi) i.classList.toggle("yanik", Date.now() - (zaman[k] ?? 0) < 1500);
  });

  const es = new EventSource("/events");
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    for (const f of dinleyiciler[m.tur] ?? []) f(m.veri);
  };
  es.onerror = () => (kopuk.hidden = false);
  es.onopen = () => (kopuk.hidden = true);

  const [, k, n] = location.hash.match(/^#(tanitim|demo)(?:\/(\d+))?$/) ?? [];
  sekmeAc(k ?? "tanitim", n ? n - 1 : undefined);
}
