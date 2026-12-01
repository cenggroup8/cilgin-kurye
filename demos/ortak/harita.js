// Üstten şehir haritası (contracts koordinatları: x doğu, z güney, metre). Tıklanan yolu verir.
const OLCEK = 1.7, KENAR = 25;
export const X = (m) => KENAR + m * OLCEK;

export function haritaKur(canvas, plan) {
  const c = canvas.getContext("2d");
  const dugum = new Map(plan.nodes.map((n) => [n.id, n]));
  const yol = new Map(plan.segments.map((q) => [q.id, q]));
  const uclar = (id) => { const q = yol.get(id); return [dugum.get(q.a), dugum.get(q.b)]; };
  const nokta = (id, t) => { const [a, b] = uclar(id); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; };

  function zemin() {
    c.clearRect(0, 0, 900, 900);
    c.fillStyle = "#2c353f";
    for (const b of plan.buildings ?? []) { c.beginPath(); b.footprint.forEach(([x, z], i) => c[i ? "lineTo" : "moveTo"](X(x), X(z))); c.fill(); }
    c.lineWidth = 24; c.strokeStyle = "#4a5461"; c.lineCap = "square";
    for (const q of plan.segments) cizgi(q.id);
    c.fillStyle = "#8f9bab"; c.font = "12px system-ui"; c.textAlign = "center"; c.textBaseline = "middle";
    for (const q of plan.segments) { const p = nokta(q.id, 0.5); c.fillText(String(q.id), X(p.x), X(p.z)); }
  }
  function cizgi(id) { const [a, b] = uclar(id); c.beginPath(); c.moveTo(X(a.x), X(a.z)); c.lineTo(X(b.x), X(b.z)); c.stroke(); }

  /** Metreye en yakın yol; yola uzaksa null. */
  function enYakin(x, z, sinir = 16) {
    let en = null;
    for (const q of plan.segments) {
      const [a, b] = uclar(q.id);
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      const uzak = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (uzak <= sinir && (!en || uzak < en.uzak)) en = { segment: q.id, pos: Math.round(t * 100) / 100, uzak, x: a.x + dx * t, z: a.z + dz * t };
    }
    return en;
  }
  const metre = (e) => {
    const oran = 900 / canvas.clientWidth;
    return { x: (e.offsetX * oran - KENAR) / OLCEK, z: (e.offsetY * oran - KENAR) / OLCEK };
  };
  return { c, zemin, cizgi, nokta, enYakin, metre };
}
