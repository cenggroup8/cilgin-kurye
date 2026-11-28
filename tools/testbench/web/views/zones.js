// Module view "zones" (Muhib, M6-2): the board seen from above, 3 × 3 zones.
// Each hand hit (event hit_sent) and the earthquake event the detector made of it (event
// quake, src hit) is one row in its zone: green = the right zone, yellow = the zone next to
// it (allowed by v2.1), red = further away or not found. The dots are the centres the
// detector gave (u, v). Motor events are counted at the bottom.
const NS = "http://www.w3.org/2000/svg";
const SIZE = 330;

const near = (a, b) => Math.abs(Math.floor(a / 3) - Math.floor(b / 3)) <= 1 && Math.abs((a % 3) - (b % 3)) <= 1;

export default function view(el) {
  el.innerHTML = `<h2>Vuruş bölgeleri (3 × 3, üstten)</h2>
    <div class="zones-wrap"><svg class="zones" viewBox="0 0 ${SIZE} ${SIZE}" role="img"></svg>
    <div class="zones-side"><p class="zones-sum"></p>
    <p class="note">Her vuruş, gönderildiği bölgede sayılır. <b class="z-ok">Yeşil</b>: algılayıcı aynı bölgeyi buldu.
    <b class="z-near">Sarı</b>: komşu bölge (v2.1 buna izin veriyor). <b class="z-bad">Kırmızı</b>: uzak bölge ya da olay yok.
    Noktalar algılayıcının verdiği merkez.</p></div></div>`;
  const svg = el.querySelector("svg");
  const sum = el.querySelector(".zones-sum");
  const hits = []; // { zone, found: zone | null, mag }
  let pending = null;
  let motor = 0;
  let falseEvents = 0;

  const draw = () => {
    const cell = SIZE / 3;
    const parts = [];
    for (let z = 0; z < 9; z++) {
      const x = (z % 3) * cell;
      const y = Math.floor(z / 3) * cell;
      const mine = hits.filter((h) => h.zone === z);
      const done = mine.filter((h) => h.found !== undefined);
      const ok = done.filter((h) => h.found === z).length;
      const nearOk = done.filter((h) => h.found !== null && h.found !== z && near(h.found, z)).length;
      const bad = done.length - ok - nearOk;
      const cls = !done.length ? "z-empty" : bad ? "z-bad" : nearOk ? "z-near" : "z-ok";
      parts.push(`<rect x="${x + 2}" y="${y + 2}" width="${cell - 4}" height="${cell - 4}" rx="6" class="zone ${cls}"><title>bölge ${z}: ${mine.length} vuruş, ${ok} doğru, ${nearOk} komşu, ${bad} uzak / yok</title></rect>`);
      parts.push(`<text x="${x + 8}" y="${y + 20}" class="z-no">${z}</text>`);
      if (mine.length) parts.push(`<text x="${x + cell / 2}" y="${y + cell / 2 + 6}" text-anchor="middle" class="z-count">${ok}${nearOk ? ` +${nearOk}` : ""} / ${mine.length}</text>`);
      const last = done[done.length - 1];
      if (last?.found !== undefined && last.found !== null) {
        parts.push(`<text x="${x + cell / 2}" y="${y + cell - 12}" text-anchor="middle" class="z-mag">son güç ${last.mag.toFixed(1)}${last.found !== z ? ` → bölge ${last.found}` : ""}</text>`);
      }
    }
    for (const h of hits) if (h.u !== undefined) parts.push(`<circle cx="${h.u * SIZE}" cy="${h.v * SIZE}" r="4" class="z-dot"><title>bölge ${h.zone} vuruşu, bulunan merkez ${h.u.toFixed(2)}, ${h.v.toFixed(2)}</title></circle>`);
    svg.innerHTML = parts.join("");
    svg.setAttribute("aria-label", `${hits.length} hits on 9 zones`);
    const found = hits.filter((h) => h.found !== undefined && h.found !== null);
    const right = found.filter((h) => h.found === h.zone).length;
    const nearOk = found.filter((h) => near(h.found, h.zone)).length;
    sum.textContent = `${hits.length} vuruş · ${found.length} olay · ${right} doğru bölge · ${nearOk} doğru ya da komşu · ${motor} motor olayı${falseEvents ? ` · ${falseEvents} vuruşsuz olay` : ""}`;
  };

  draw();
  return {
    rec(r) {
      if (r.kind !== "event") return;
      if (r.name === "hit_sent") {
        if (pending && pending.found === undefined) pending.found = null; // the last one gave no event
        pending = { zone: Number(r.data?.zone ?? 4), t: r.t };
        hits.push(pending);
        draw();
      } else if (r.name === "quake") {
        if (r.data?.src === "motor") motor++;
        else if (pending && pending.found === undefined && r.t - pending.t < 1) {
          pending.found = Number(r.data?.zone);
          pending.mag = Number(r.data?.mag ?? 0);
          pending.u = Number(r.data?.u);
          pending.v = Number(r.data?.v);
        } else falseEvents++;
        draw();
      }
    },
    end() {
      if (pending && pending.found === undefined) pending.found = null;
      draw();
    },
  };
}

// The look of the view, once per page.
if (!document.getElementById("zones-style")) {
  const st = document.createElement("style");
  st.id = "zones-style";
  st.textContent = `
  .zones-wrap { display: flex; gap: 18px; align-items: flex-start; flex-wrap: wrap; }
  svg.zones { width: ${SIZE}px; max-width: 100%; height: auto; flex: none; }
  .zones-side { flex: 1; min-width: 200px; }
  .zones-sum { font-weight: 600; margin: 0 0 8px; }
  .zone { fill: var(--surface); stroke: var(--line); stroke-width: 1.5; }
  .zone.z-ok { fill: color-mix(in srgb, var(--good) 22%, var(--surface)); stroke: var(--good); }
  .zone.z-near { fill: color-mix(in srgb, var(--warning) 25%, var(--surface)); stroke: var(--warning); }
  .zone.z-bad { fill: color-mix(in srgb, var(--critical) 18%, var(--surface)); stroke: var(--critical); }
  .z-no { fill: var(--ink-2); font-size: 12px; }
  .z-count { fill: var(--ink); font-size: 22px; font-weight: 600; }
  .z-mag { fill: var(--ink-2); font-size: 11px; }
  .z-dot { fill: var(--ink); opacity: .55; }
  b.z-ok { color: var(--good-ink); } b.z-near { color: var(--warning); } b.z-bad { color: var(--critical); }`;
  document.head.append(st);
}
