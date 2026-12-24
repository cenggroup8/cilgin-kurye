// Paket kuyruğu şeridi: her takım için bir satır, soldan sağa paketin yolu.
//   yolda → depo kuyruğu → kurye → teslim (kuyruk doluysa: kaçan)
// Sıra: ilk gelen paket ilk çıkar. Kuyruğun önü sağdadır (kuryeler tarafı), yeni paket sola eklenir.
// Sayılar gerçek M1 kodundan gelir (Deliveries.teamQueues). Uçan kutular iki durumun farkından çizilir.
import { el } from "./ortak.js";

const AZ_HAREKET = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Bir paketi `nereden` öğesinden `nereye` öğesine uçurur. */
function ucur(nereden, nereye, renk, no = "", kacti = false) {
  if (AZ_HAREKET.matches || !nereden?.offsetParent || !nereye?.offsetParent) return;
  const a = nereden.getBoundingClientRect(), b = nereye.getBoundingClientRect(), boy = 26;
  const kutu = el("i", { class: `paket ucan${kacti ? " kacan" : ""}`, style: `--t:${renk};left:${a.left + a.width / 2 - boy / 2}px;top:${a.top + a.height / 2 - boy / 2}px`, "aria-hidden": "true" }, String(no));
  document.body.append(kutu);
  const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2;
  kutu.animate([
    { transform: "translate(0,0) scale(1)" },
    { transform: `translate(${dx / 2}px,${dy / 2 - 26}px) scale(1.25)`, offset: 0.5 },
    { transform: `translate(${dx}px,${dy}px) scale(1)`, opacity: kacti ? 0 : 1 },
  ], { duration: 700, easing: "ease-in-out" }).finished.finally(() => kutu.remove());
}

export function kuyrukKur(kap, takimlar, renkler) {
  const satirlar = takimlar.map((ad, t) => {
    const gelen = el("i", { class: "paket" }), gelenYazi = el("small");
    const yol = el("div", { class: "kyol" }, gelen);
    const yerler = el("div", { class: "kyerler", role: "img" }), yerYazi = el("small");
    const kuryeler = el("div", { class: "kkuryeler" });
    const teslim = el("b"), kacan = el("b");
    const teslimKutu = el("div", { class: "ksayi", "data-ad": "teslim" }, el("i", { class: "paket", "aria-hidden": "true" }), teslim);
    const kacanKutu = el("div", { class: "ksayi kacti", "data-ad": "kaçan" }, el("i", { class: "paket kacan", "aria-hidden": "true" }), kacan);
    const satir = el("div", { class: "ksatir", style: `--t:${renkler[t]}` },
      el("div", { class: "kad" }, ad), el("div", {}, yol, gelenYazi), el("div", {}, yerler, yerYazi), kuryeler, teslimKutu, kacanKutu);
    return { satir, yol, gelen, gelenYazi, yerler, yerYazi, kuryeler, teslim, teslimKutu, kacan, kacanKutu, kurye: new Map() };
  });
  kap.replaceChildren(
    el("div", { class: "ksatir kbaslik" }, ...["Takım", "Yeni paket yolda", "Depo kuyruğu", "Kuryeler", "Teslim", "Kaçan"].map((y) => el("div", {}, y))),
    ...satirlar.map((s) => s.satir));

  let onceki = null;
  return (d) => {
    const basladi = !["lobby", "countdown"].includes(d.asama);
    const yeni = d.kuyruk.map((q) => ({ ...q, paketli: new Map(d.oyuncular.filter((p) => p.takim === q.team && p.paket).map((p) => [p.no, p.paketNo ?? ""])) }));
    d.kuyruk.forEach((q, t) => {
      const s = satirlar[t];
      // Kuyruktaki yerler: dolu kutu = bekleyen paket.
      while (s.yerler.children.length > q.size) s.yerler.lastChild.remove();
      while (s.yerler.children.length < q.size) s.yerler.append(el("i", { class: "paket bosyer" }));
      const son = q.size - 1; // kuyruğun önü
      [...s.yerler.children].forEach((k, i) => {
        const dolu = son - i < q.waiting;
        k.classList.toggle("dolu", dolu);
        k.textContent = dolu ? String(q.siradaki + son - i) : "";
      });
      s.yerler.setAttribute("aria-label", `${takimlar[t]} takım: ${q.size} yerden ${q.waiting} paket bekliyor${q.waiting ? `, sırada ${q.siradaki} numara var` : ""}`);
      s.satir.dataset.hal = q.waiting === 0 ? "bos" : q.waiting >= q.size ? "dolu" : "";
      s.yerYazi.textContent = `${q.waiting} / ${q.size}${q.waiting === 0 ? " · boş: kurye bekler" : q.waiting >= q.size ? " · dolu: gelen kaçar" : ""}`;
      // Yoldaki paket: kuyruğa yaklaştıkça sağa kayar.
      const gelecek = q.nextIn_s <= d.kalan;
      s.gelen.hidden = !gelecek;
      s.gelen.style.left = `${100 * Math.min(1, Math.max(0, 1 - q.nextIn_s / d.kuyrukAraligi))}%`;
      s.gelenYazi.textContent = !gelecek ? "bu oyunda başka paket gelmeyecek" : basladi ? `${Math.ceil(q.nextIn_s)} s sonra` : `oyun başlayınca, ${Math.ceil(d.kuyrukAraligi)} s'de bir`;
      // Kuryeler.
      const uyeler = d.oyuncular.filter((p) => p.takim === t);
      for (const [no, k] of s.kurye) if (!uyeler.some((p) => p.no === no)) { k.kutu.remove(); s.kurye.delete(no); }
      for (const p of uyeler) {
        let k = s.kurye.get(p.no);
        if (!k) {
          k = { yer: el("i", { class: "paket bosyer" }), ad: el("b"), ne: el("small") };
          k.kutu = el("div", { class: "kkurye" }, k.yer, el("div", {}, k.ad, k.ne));
          s.kurye.set(p.no, k);
          s.kuryeler.append(k.kutu);
        }
        k.yer.classList.toggle("dolu", !!p.paket);
        k.yer.textContent = p.paket ? String(p.paketNo ?? "") : "";
        k.ad.textContent = p.ad;
        k.ne.textContent = p.x === undefined ? "hazır" : p.ceza > 0 ? `düştü, ${Math.ceil(p.ceza)} s ceza` : p.paket ? `götürüyor · ${p.puan} puan` : p.depoda && q.waiting === 0 ? "depoda paket bekliyor" : "depoya dönüyor";
        k.kutu.classList.toggle("bekliyor", !p.paket && !!p.depoda && q.waiting === 0);
      }
      s.teslim.textContent = String(q.delivered);
      s.kacan.textContent = String(q.missed);
      s.kacanKutu.classList.toggle("var", q.missed > 0);
      // Önceki durumdan farklar uçan paket olur. Sayı küçüldüyse yeni oyun başlamıştır.
      const e = onceki?.[t];
      if (!e || !basladi || q.delivered < e.delivered || q.missed < e.missed) return;
      const alan = [...yeni[t].paketli.keys()].filter((no) => !e.paketli.has(no));
      const veren = [...e.paketli.keys()].filter((no) => !yeni[t].paketli.has(no));
      if (q.waiting - e.waiting + alan.length > 0) ucur(s.gelen, s.yerler.children[q.size - Math.max(1, q.waiting)], renkler[t], q.siradaki + Math.max(0, q.waiting - 1));
      if (q.missed > e.missed) ucur(s.gelen, s.kacanKutu, renkler[t], "", true);
      for (const no of alan) ucur(s.yerler.children[son], s.kurye.get(no)?.yer, renkler[t], yeni[t].paketli.get(no));
      if (alan.length && !AZ_HAREKET.matches) for (const k of s.yerler.querySelectorAll(".dolu")) k.animate([{ transform: "translateX(-31px)" }, { transform: "none" }], { duration: 350, easing: "ease-out" });
      if (q.delivered > e.delivered) for (const no of veren) ucur(s.kurye.get(no)?.yer, s.teslimKutu, renkler[t], e.paketli.get(no));
    });
    onceki = yeni;
  };
}
