// Module view "board" (Muhib, M6-3): the 788 LEDs of the city board, at their real places
// from the LED map (event view.led_map, sent once by adapters/m6/leds.cpp), in the colours the LED
// part sends to the strips (event view.leds, 5 a second). Same idea as the board view of
// tools/emulators, but with the real map and the real post processing.
//
// The sent values are after gamma (an LED at 128 looks much brighter than half of 255), so
// for the screen they are turned back with 1/2.2; without that the board looks too dark.
const BG = "#101114";

export default function view(el) {
  el.innerHTML = `<h2>LED tahta (788 LED, gerçek LED haritası)</h2>
    <canvas class="board-canvas" role="img" aria-label="LED board"></canvas>
    <p class="board-info note">LED haritası bekleniyor…</p>`;
  const canvas = el.querySelector("canvas");
  const info = el.querySelector(".board-info");
  const ctx = canvas.getContext("2d");
  let map = null; // { u: number[], v: number[], chains }
  let last = null; // { rgb, ma, t }
  let frames = 0;
  const screen = new Uint8Array(256).map((_, i) => Math.round(255 * Math.pow(i / 255, 1 / 2.2)));

  const draw = () => {
    const w = Math.min(560, el.clientWidth - 4 || 560);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${w}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, w);
    if (!map) return;
    const pad = 14;
    const s = w - 2 * pad;
    const r = Math.max(1.6, s / 260);
    for (let i = 0; i < map.u.length; i++) {
      const x = pad + (map.u[i] / 1000) * s;
      const y = pad + (map.v[i] / 1000) * s;
      let c = "#2a2c31";
      if (last) {
        const k = i * 6;
        const rr = screen[parseInt(last.rgb.slice(k, k + 2), 16)];
        const gg = screen[parseInt(last.rgb.slice(k + 2, k + 4), 16)];
        const bb = screen[parseInt(last.rgb.slice(k + 4, k + 6), 16)];
        if (rr + gg + bb > 0) c = `rgb(${rr},${gg},${bb})`;
      }
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
    }
    info.textContent = last
      ? `${frames}. görüntü, ${last.t.toFixed(1)} s · tahminî akım ${last.ma} mA · ${map.u.length} LED, zincir A ${map.chains[0]} + B ${map.chains[1]}. Renkler şeride giden değerler (gamma ve güç sınırından sonra), ekran için geri çevrildi.`
      : `${map.u.length} LED yerleştirildi, renk bekleniyor…`;
  };

  new ResizeObserver(() => draw()).observe(el);
  draw();
  return {
    rec(r) {
      if (r.kind !== "event") return;
      if (r.name === "view.led_map" && Array.isArray(r.data?.u)) {
        map = { u: r.data.u, v: r.data.v, chains: r.data.chains ?? [0, 0] };
        draw();
      } else if (r.name === "view.leds" && typeof r.data?.rgb === "string") {
        last = { rgb: r.data.rgb, ma: r.data.ma ?? 0, t: r.t };
        frames++;
        draw();
      }
    },
  };
}

if (!document.getElementById("board-style")) {
  const st = document.createElement("style");
  st.id = "board-style";
  st.textContent = `.board-canvas { display: block; border-radius: 8px; max-width: 100%; }`;
  document.head.append(st);
}
