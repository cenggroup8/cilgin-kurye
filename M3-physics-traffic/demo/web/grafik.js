// Küçük SVG grafikleri: tek eksen, ince çizgi, açıklama satırında güncel değer, üzerine gelince ayrıntı.
const NS = "http://www.w3.org/2000/svg";
const s = (tag, a = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
const h = (tag, cls, yazi) => { const e = document.createElement(tag); if (cls) e.className = cls; if (yazi !== undefined) e.textContent = yazi; return e; };
const G = 640, SOL = 44, SAG = 12, UST = 10, ALT = 22;
const bicim = (v) => (v === null || v === undefined || Number.isNaN(v) ? "–" : Number(v.toFixed(Math.abs(v) < 10 ? 1 : 0)).toLocaleString("tr-TR"));

function guzelAdim(ham) {
  const p = 10 ** Math.floor(Math.log10(ham || 1));
  return [1, 2, 2.5, 5, 10].map((f) => f * p).find((x) => x >= ham);
}

/**
 * tur "cizgi" | "cubuk". ciz({ x: [etiket], seriler: [{ ad, renk, d: [sayı|null] }] })
 * secenek: { baslik, birim, xAd, tur, yukseklik, enAz }
 */
export function grafik(kap, secenek) {
  const Y = secenek.yukseklik ?? 190;
  const kok = h("figure", "grafik");
  const bas = h("figcaption");
  bas.append(h("b", null, secenek.baslik), h("span", "birim", secenek.birim ?? ""));
  const aciklama = h("div", "aciklama");
  const alan = h("div", "cizim");
  const svg = s("svg", { viewBox: `0 0 ${G} ${Y}`, role: "img", "aria-label": secenek.baslik });
  const ipucu = h("div", "gipucu");
  ipucu.hidden = true;
  alan.append(svg, ipucu);
  kok.append(bas, aciklama, alan);
  kap.append(kok);
  let veri = null, imlec = null;

  function ciz(v) {
    veri = v;
    const n = v.x.length;
    const hepsi = v.seriler.flatMap((q) => q.d).filter((q) => q !== null && q !== undefined);
    const adim = guzelAdim(Math.max(secenek.enAz ?? 4, ...hepsi, 0) / 4);
    const tepe = adim * 4;
    const yy = (q) => UST + (Y - UST - ALT) * (1 - q / tepe);
    const cubuk = secenek.tur === "cubuk";
    const en = (G - SOL - SAG) / Math.max(1, cubuk ? n : n - 1);
    const xx = (i) => SOL + (cubuk ? en * (i + 0.5) : en * i);
    svg.replaceChildren();
    for (let i = 0; i <= 4; i++) {
      svg.append(s("line", { x1: SOL, x2: G - SAG, y1: yy(adim * i), y2: yy(adim * i), class: i ? "izgara" : "taban" }));
      const t = s("text", { x: SOL - 6, y: yy(adim * i) + 4, "text-anchor": "end", class: "eksen" });
      t.textContent = bicim(adim * i);
      svg.append(t);
    }
    const seyrek = Math.max(1, Math.ceil(n / (cubuk ? 12 : 7)));
    for (let i = 0; i < n; i += seyrek) {
      const t = s("text", { x: xx(i), y: Y - 6, "text-anchor": i === 0 && !cubuk ? "start" : "middle", class: "eksen" });
      t.textContent = v.x[i];
      svg.append(t);
    }
    if (cubuk) {
      const k = v.seriler.length, w = Math.min(34, (en * 0.7) / k);
      v.seriler.forEach((q, j) => q.d.forEach((d, i) => {
        if (!d) return;
        const x = xx(i) - (k * (w + 2)) / 2 + j * (w + 2), y = yy(d), r = Math.min(4, w / 2, yy(0) - y);
        svg.append(s("path", { d: `M${x},${yy(0)}V${y + r}q0,-${r} ${r},-${r}h${w - 2 * r}q${r},0 ${r},${r}V${yy(0)}Z`, fill: q.renk }));
      }));
    } else {
      for (const q of v.seriler) {
        let yol = "", acik = false;
        q.d.forEach((d, i) => {
          if (d === null || d === undefined) { acik = false; return; }
          yol += `${acik ? "L" : "M"}${xx(i).toFixed(1)},${yy(d).toFixed(1)}`;
          acik = true;
        });
        svg.append(s("path", { d: yol, fill: "none", stroke: q.renk, "stroke-width": 2, "stroke-linejoin": "round", ...(q.kesik ? { "stroke-dasharray": "6 5" } : {}) }));
      }
    }
    aciklama.replaceChildren(...v.seriler.map((q) => {
      const a = h("span");
      const kare = h("i");
      kare.style.background = q.renk;
      const son = cubuk ? undefined : [...q.d].reverse().find((d) => d !== null && d !== undefined);
      a.append(kare, q.ad);
      if (secenek.sonDeger !== false && !cubuk) a.append(h("b", null, ` ${bicim(son)}`));
      return a;
    }));
    imlec = s("line", { y1: UST, y2: Y - ALT, class: "imlec", visibility: "hidden" });
    svg.append(imlec);
    svg.onmousemove = (e) => {
      const kutu = svg.getBoundingClientRect();
      const px = ((e.clientX - kutu.left) / kutu.width) * G;
      const i = Math.max(0, Math.min(n - 1, cubuk ? Math.floor((px - SOL) / en) : Math.round((px - SOL) / en)));
      imlec.setAttribute("x1", xx(i)); imlec.setAttribute("x2", xx(i)); imlec.setAttribute("visibility", "visible");
      ipucu.hidden = false;
      ipucu.replaceChildren(h("b", null, `${veri.x[i]}${secenek.xAd ? " " + secenek.xAd : ""}`), ...veri.seriler.map((q) => h("div", null, `${q.ad}: ${bicim(q.d[i])} ${secenek.birim ?? ""}`)));
      ipucu.style.left = `${Math.min(75, (xx(i) / G) * 100)}%`;
    };
    svg.onmouseleave = () => { ipucu.hidden = true; imlec?.setAttribute("visibility", "hidden"); };
  }
  return { ciz, kok };
}

/** Son N örneği tutan canlı çizgi grafiği: ekle([değerler]) */
export function canliGrafik(kap, secenek, seriler, n = 60) {
  const g = grafik(kap, secenek);
  const d = seriler.map(() => Array(n).fill(null));
  const x = Array.from({ length: n }, (_, i) => (i === n - 1 ? "şimdi" : `-${n - 1 - i} s`));
  const yenile = () => g.ciz({ x, seriler: seriler.map((q, i) => ({ ...q, d: d[i] })) });
  yenile();
  return {
    ekle(degerler, cizsin = true) { degerler.forEach((v, i) => { d[i].push(v); d[i].shift(); }); if (cizsin) yenile(); },
    ad(i, yeni) { if (seriler[i].ad !== yeni) { seriler[i].ad = yeni; yenile(); } },
    yenile,
  };
}
