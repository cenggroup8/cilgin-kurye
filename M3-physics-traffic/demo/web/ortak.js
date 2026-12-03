// M3 sunumunun sekmeleri ve canlı demo bağlantısı.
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

export async function eylem(ad, veri = {}) {
  const r = await fetch(`/action/${ad}`, { method: "POST", body: JSON.stringify(veri) });
  return r.json();
}

const dinleyiciler = {};
export const dinle = (tur, fn) => (dinleyiciler[tur] ??= []).push(fn);

/** Demo sekmesinin üstündeki "Son işlem" şeridi. */
export const sunum = { girdi() {}, cikti() {} };

export const bilgiAl = async () => (await fetch("/info")).json();

/** Sade olay akışı: en yeni üstte. */
export function akisEkle(kutu, metin, sinif = "", sinir = 6) {
  kutu.prepend(el("li", { class: sinif }, metin));
  while (kutu.children.length > sinir) kutu.lastChild.remove();
}

/**
 * Demo sekmesi serbesttir: sıra yoktur, her kategorideki her düğme her an kullanılabilir.
 * kategoriler: { ad, aciklama, goster: ["görünüm adı"] }
 */
export function sunumKur(bilgi, kategoriler, secenek = {}) {
  const t = bilgi.tanim;
  document.title = `${t.kod} · ${t.baslik}`;
  const gorunumler = $("gorunumler");
  let no = 0, sekme = "tanitim", events;

  // ---------- Tanıtım ----------
  const madde = (s) => el("li", {}, el("div", {}, el("b", {}, s.veri), el("span", {}, s.kimden)));
  const tanitim = el("section", { class: "pano tanitim" },
    el("p", { class: "ozet" }, t.ozet),
    el("div", { class: "akis" },
      el("div", { class: "sutun girdi" }, el("h2", {}, "Girdiler"), el("ul", {}, ...t.girdiler.map(madde))),
      el("div", { class: "ok" }, "→"),
      el("div", { class: "modul" }, el("strong", {}, t.kod), el("span", {}, t.baslik)),
      el("div", { class: "ok" }, "→"),
      el("div", { class: "sutun cikti" }, el("h2", {}, "Çıktılar"), el("ul", {}, ...t.ciktilar.map(madde)))),
    el("p", { class: "sahte" }, el("b", {}, "Bu demoda: "), t.sahte),
    el("button", { class: "buyukdugme ana", onclick: () => sekmeAc("senaryolar") }, "Demo senaryolarına geç →"));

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
    setLive(k.goster.includes("sehir"));
    secenek.secildi(k.goster);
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
  const panolar = { tanitim, senaryolar: secenek.senaryolar.element, demo };
  const ADLAR = { senaryolar: "Demo Senaryoları", tanitim: "Tanıtım", demo: "Demo" };
  const sekmeler = Object.keys(panolar).map((k) => el("button", { onclick: () => sekmeAc(k) }, ADLAR[k]));
  function sekmeAc(k, adim) {
    sekme = k;
    Object.entries(panolar).forEach(([ad, p]) => (p.hidden = ad !== k));
    sekmeler.forEach((b, i) => {
      const active = Object.keys(panolar)[i] === k;
      b.classList.toggle("secili", active);
      b.setAttribute("aria-pressed", String(active));
    });
    if (k === "demo") git(adim ?? no);
    else {
      setLive(false);
      secenek.secildi([]);
      history.replaceState(null, "", `#${k}`);
      if (k === "senaryolar") secenek.senaryolar.open();
    }
    window.scrollTo(0, 0);
  }

  const kopuk = el("div", { class: "kopuk", hidden: "" }, "Demo kapalı. Başlatıcı penceresini kontrol edin.");
  document.body.prepend(
    el("header", {}, el("span", { class: "kodrozet" }, t.kod), el("h1", {}, t.baslik), el("nav", {}, ...sekmeler)),
    kopuk, el("main", {}, ...Object.values(panolar)));

  // Başlığın yüksekliği ekran genişliğine göre değişir; yapışkan şerit onun altında durmalı.
  if (window.ResizeObserver) {
    const ust = document.querySelector("header");
    new ResizeObserver(() => document.documentElement.style.setProperty("--ust", `${ust.offsetHeight}px`)).observe(ust);
  }

  window.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.matches?.("input, textarea, select, [contenteditable]")) return;
    if (sekme === "senaryolar") secenek.senaryolar.keydown(e);
    if (sekme === "demo" && e.key === "PageDown") { e.preventDefault(); git(no + 1); }
    if (sekme === "demo" && e.key === "PageUp") { e.preventDefault(); git(no - 1); }
  });

  function setLive(active) {
    if (!active && events) {
      events.close();
      events = undefined;
      kopuk.hidden = true;
    }
    if (active && !events) {
      events = new EventSource("/events");
      events.onmessage = (e) => {
        const m = JSON.parse(e.data);
        for (const f of dinleyiciler[m.tur] ?? []) f(m.veri);
      };
      events.onerror = () => (kopuk.hidden = false);
      events.onopen = () => (kopuk.hidden = true);
    }
  }

  const [, k, n] = location.hash.match(/^#(senaryolar|tanitim|demo)(?:\/(\d+))?$/) ?? [];
  sekmeAc(k ?? "tanitim", n ? n - 1 : undefined);
}
