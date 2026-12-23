// M4 sunumu: senaryo slaytları, tanıtım ve serbest oyun.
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

export const bilgiAl = async () => (await fetch("/info")).json();

/**
 * Demo sekmesi serbesttir: sıra yoktur, her kategorideki her düğme her an kullanılabilir.
 * kategoriler: { ad, aciklama, goster: ["görünüm adı"] }
 */
export function sunumKur(bilgi, kategoriler, { senaryolar, secildi }) {
  const t = bilgi.tanim;
  document.title = `${t.kod} · ${t.baslik}`;
  const gorunumler = $("gorunumler");
  let no = 0, sekme;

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
  const demo = el("section", { class: "pano demo" },
    el("aside", {}, liste),
    el("div", { class: "sahne" }, baslikYeri, gorunumler));
  gorunumler.hidden = false;

  const maddeler = kategoriler.map((k, i) => {
    const li = el("li", { onclick: () => git(i) }, k.ad);
    liste.append(li);
    return li;
  });
  function git(i) {
    no = Math.max(0, Math.min(kategoriler.length - 1, i || 0));
    const k = kategoriler[no];
    history.replaceState(null, "", `#demo/${no + 1}`);
    maddeler.forEach((li, j) => li.classList.toggle("secili", j === no));
    baslikYeri.replaceChildren(...(k.aciklama ? [el("div", { class: "katbas" }, el("h2", {}, k.ad), el("p", {}, k.aciklama))] : []));
    for (const g of gorunumler.children) g.hidden = !k.goster?.includes(g.dataset.g);
    secildi(k.goster);
  }

  // ---------- üst çubuk ----------
  const panolar = { tanitim, senaryolar: senaryolar.element, demo };
  const ADLAR = { tanitim: "Tanıtım", senaryolar: "Demo Senaryoları", demo: "Demo" };
  const sekmeler = Object.keys(panolar).map((k) => el("button", { onclick: () => sekmeAc(k) }, ADLAR[k]));
  function sekmeAc(k, adim) {
    sekme = k;
    Object.entries(panolar).forEach(([ad, p]) => (p.hidden = ad !== k));
    sekmeler.forEach((button, i) => {
      const active = Object.keys(panolar)[i] === k;
      button.classList.toggle("secili", active);
      button.setAttribute("aria-pressed", String(active));
    });
    if (k === "demo") git(adim ?? no);
    else {
      history.replaceState(null, "", `#${k}`);
      secildi([]);
    }
    if (k === "senaryolar") senaryolar.open();
    window.scrollTo(0, 0);
  }

  document.body.prepend(
    el("header", {}, el("span", { class: "kodrozet" }, t.kod), el("h1", {}, t.baslik), el("nav", {}, ...sekmeler)),
    el("main", {}, ...Object.values(panolar)));

  // Sunum kumandası: PageDown / PageUp kategori değiştirir.
  window.addEventListener("keydown", (e) => {
    if (sekme === "senaryolar") senaryolar.keydown(e);
    if (sekme === "demo" && e.key === "PageDown") { e.preventDefault(); git(no + 1); }
    if (sekme === "demo" && e.key === "PageUp") { e.preventDefault(); git(no - 1); }
  });

  const [, k, n] = location.hash.match(/^#(senaryolar|tanitim|demo)(?:\/(\d+))?$/) ?? [];
  sekmeAc(k ?? "tanitim", n ? n - 1 : undefined);
}
