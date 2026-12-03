import { $, el, eylem, dinle, bilgiAl, akisEkle, sunumKur, sunum } from "./ortak.js";
import { canliGrafik } from "./grafik.js";
import { haritaKur, X } from "./harita.js";

const senaryoModulu = "/scenario-assets/senaryolar.js";
const { senaryoSunumu } = await import(/* @vite-ignore */ senaryoModulu);

const bilgi = await bilgiAl();
const { plan } = bilgi.ek;
const RENK = ["#2a78d6", "#008300", "#4a3aa7", "#eda100"];
const TAKIM = ["Mavi", "Yeşil", "Mor", "Sarı"];
const ENGEL = { road_work: "Yol çalışması (yolu kapatır)", heavy_traffic: "Yoğun trafik", accident: "Kaza", puddle: "Su birikintisi" };
const KISA = { road_work: "KAPALI", heavy_traffic: "yoğun", accident: "kaza", puddle: "su" };
const ASAMA = { toStore: "depoya gidiyor", pickup: "depoda paket bekliyor", toDelivery: "teslimata gidiyor", deliver: "teslim ediyor" };

// ---- sürüş sayfası (M3'ün kendi sayfası) ----
const f = $("surus");
const yukle = () => (f.src = bilgi.ek.adres);
$("yenile").onclick = yukle;
$("ayri").href = bilgi.ek.adres;


// ---- canlı şehir ----
const canvas = $("harita");
const H = haritaKur(canvas, plan);
let arac = "rota", takim = 0, imlec = null, durum = null, rota = null, rotaAday = null;
let sehirAcik = false;

function ciz() {
  if (!durum) return;
  const c = H.c, d = durum;
  H.zemin();
  c.textAlign = "center"; c.textBaseline = "middle";
  for (const a of plan.adaylar) { c.fillStyle = rotaAday === a.id ? "#fff" : "#7c8798"; c.fillRect(X(a.x) - 4, X(a.z) - 4, 8, 8); }
  for (const s of plan.stores) { c.fillStyle = RENK[s.team]; c.fillRect(X(s.pickup.x) - 16, X(s.pickup.z) - 16, 32, 32); c.fillStyle = "#fff"; c.font = "bold 15px system-ui"; c.fillText("D", X(s.pickup.x), X(s.pickup.z)); }
  for (const e of d.engeller) {
    const p = H.nokta(e.segment, e.pos);
    if (e.type !== "puddle") { c.strokeStyle = e.type === "road_work" ? "rgba(239,68,68,.6)" : "rgba(245,158,11,.4)"; c.lineWidth = 24; c.lineCap = "butt"; H.cizgi(e.segment); }
    c.fillStyle = e.type === "puddle" ? "#38bdf8" : "#fff"; c.font = "bold 17px system-ui";
    if (e.type === "puddle") { c.beginPath(); c.arc(X(p.x), X(p.z), 11, 0, 7); c.fill(); }
    c.fillStyle = "#fff"; c.fillText(KISA[e.type], X(p.x), X(p.z) - 22);
  }
  const cizgi = (noktalar, renk, en, kesik) => {
    if (noktalar.length < 2) return;
    c.strokeStyle = renk; c.lineWidth = en; c.setLineDash(kesik); c.lineJoin = "round";
    c.beginPath(); noktalar.forEach(([x, z], i) => c[i ? "lineTo" : "moveTo"](X(x), X(z))); c.stroke(); c.setLineDash([]);
  };
  for (const b of d.botlar) { cizgi(b.iz, RENK[b.takim], 3, [7, 6]); if (b.hedef) { c.strokeStyle = RENK[b.takim]; c.lineWidth = 3; c.strokeRect(X(b.hedef[0]) - 8, X(b.hedef[1]) - 8, 16, 16); } }
  if (rota) cizgi(rota.noktalar, "#fff", 6, []);
  for (const [x, z, yon, hal] of d.araclar) {
    c.save(); c.translate(X(x), X(z)); c.rotate(-yon);
    c.fillStyle = hal === 2 ? "#ef4444" : hal === 1 ? "#f59e0b" : "#cbd5e1";
    c.fillRect(-6, -3, 12, 6); c.restore();
  }
  for (const b of d.botlar) {
    c.beginPath(); c.arc(X(b.xz[0]), X(b.xz[1]), 11, 0, 7);
    c.fillStyle = RENK[b.takim]; c.fill(); c.lineWidth = 3; c.strokeStyle = b.dustu ? "#ef4444" : "#fff"; c.stroke();
    c.fillStyle = "#fff"; c.font = "bold 12px system-ui"; c.fillText(String(b.no), X(b.xz[0]), X(b.xz[1]));
  }
  if (imlec && arac !== "rota") { c.globalAlpha = 0.6; c.strokeStyle = arac === "sil" ? "#f87171" : "#fff"; c.lineWidth = 12; c.lineCap = "butt"; H.cizgi(imlec.segment); c.globalAlpha = 1; }
}

const enYakinAday = (m) => plan.adaylar.map((a) => ({ ...a, u: Math.hypot(a.x - m.x, a.z - m.z) })).sort((a, b) => a.u - b.u)[0];
async function rotaSor(duyur) {
  rota = await eylem("rota", { takim, aday: rotaAday });
  const s = (v) => (v === null ? "ulaşılamıyor" : `${v.toFixed(1)} s`);
  const fark = rota.sure !== null && rota.bosSure !== null ? rota.sure - rota.bosSure : null;
  $("rotaSonuc").replaceChildren(`${TAKIM[takim]} depo → adres ${rotaAday}: `, el("b", {}, s(rota.sure)),
    el("div", {}, `Engelsiz şehirde: ${s(rota.bosSure)}${fark > 0.05 ? ` · engeller yüzünden +${fark.toFixed(1)} s` : ""}`),
    el("div", { style: "color:var(--soluk);font-size:14px" }, rota.yollar.length ? `Geçilen yollar: ${rota.yollar.join(" → ")}` : ""));
  if (duyur) sunum.cikti(`Rota: ${s(rota.sure)} (engelsiz ${s(rota.bosSure)}), ${rota.yollar.length} yol`, rota.sure === null ? "hata" : "iyi");
  ciz();
}
canvas.onmousemove = (e) => { const m = H.metre(e); imlec = H.enYakin(m.x, m.z); };
canvas.onmouseleave = () => (imlec = null);
canvas.onclick = async (e) => {
  const m = H.metre(e);
  if (arac === "rota") {
    const a = enYakinAday(m);
    if (a.u > 25) return;
    rotaAday = a.id;
    sunum.girdi(`Rota iste: ${TAKIM[takim]} depo → adres ${a.id}`);
    return rotaSor(true);
  }
  const n = H.enYakin(m.x, m.z);
  if (!n) return;
  const yazi = arac === "sil" ? `Yol ${n.segment} üstündeki engelleri kaldır` : `${ENGEL[arac]}, yol ${n.segment}`;
  sunum.girdi(`Haritadan: ${yazi}`);
  const r = await eylem("engel", { tur: arac, segment: n.segment, pos: n.pos });
  sunum.cikti(r.ok ? "M3 rotaları ve trafiği yeni engele göre hesaplıyor" : "Bu yolda engel yok", r.ok ? "iyi" : "hata");
  if (rotaAday !== null) {
    const eski = rota?.sure;
    await rotaSor(false);
    if (eski !== rota.sure) sunum.cikti(`Seçili rota değişti: ${eski?.toFixed(1) ?? "–"} s → ${rota.sure?.toFixed(1) ?? "ulaşılamıyor"}${rota.sure === null ? "" : " s"}`, "iyi");
  }
};

function secici(kap, secenekler, simdiki, sec) {
  kap.replaceChildren(...secenekler.map(([v, y]) => el("button", { class: v === simdiki ? "secili" : "", onclick: () => { sec(v); secici(kap, secenekler, v, sec); } }, y)));
}
secici($("araclar"), [["rota", "Rota göster"], ...Object.entries(ENGEL), ["sil", "Engel sil"]], arac, (v) => { arac = v; $("takimKutu").hidden = v !== "rota"; ciz(); });
secici($("takimlar"), TAKIM.map((a, i) => [i, a]), takim, (v) => { takim = v; if (rotaAday !== null) { sunum.girdi(`Rota iste: ${TAKIM[v]} depo → adres ${rotaAday}`); rotaSor(true); } });
$("durdur").onclick = async () => { const r = await eylem("durdur"); $("durdur").textContent = r.durdu ? "Devam et" : "Duraklat"; };
$("temizle").onclick = async () => { sunum.girdi("Bütün engelleri kaldır"); await eylem("engelTemizle"); sunum.cikti("Engel kalmadı", "iyi"); if (rotaAday !== null) rotaSor(false); };
$("bastan").onclick = async () => { sunum.girdi("Şehri baştan kur"); await eylem("bastan"); kaydiracKur({ arac: 30, aracHizi: 11, yogunEtki: 0.5, bot: 4, beceri: 0.7 }); rota = rotaAday = null; $("durdur").textContent = "Duraklat"; sunum.cikti("Şehir baştan kuruldu", "iyi"); };

const KAYDIRAC = [
  ["arac", "Araç sayısı", 0, 60, 1], ["aracHizi", "Araç hızı (m/s)", 5, 20, 1], ["yogunEtki", "Yoğun trafik etkisi", 0, 1, 0.1],
  ["bot", "Bot sayısı", 0, 8, 1], ["beceri", "Bot becerisi", 0, 1, 0.1],
];
function kaydiracKur(deger) {
  $("kaydiraclar").replaceChildren(...KAYDIRAC.map(([k, ad, min, max, step]) => {
    const yaz = el("b", {}, String(deger[k]));
    const giris = el("input", { type: "range", min, max, step, id: `k-${k}`, "aria-label": ad });
    giris.value = deger[k];
    giris.oninput = () => (yaz.textContent = giris.value);
    giris.onchange = async () => {
      sunum.girdi(`${ad} = ${giris.value}`);
      await eylem("ayar", { [k]: Number(giris.value) });
      sunum.cikti(k === "bot" ? "Bot sayısı değişince şehir baştan kurulur" : "Uygulandı; etkisini haritada ve grafiklerde izleyin", "iyi");
    };
    return el("div", { class: "kaydirac" }, el("span", {}, ad), giris, yaz);
  }));
}

const gk = $("grafikler");
const gArac = canliGrafik(gk, { baslik: "Şehirdeki araç sayısı", birim: "araç", enAz: 40 }, [{ ad: "araç", renk: "#2a78d6" }]);
const gHiz = canliGrafik(gk, { baslik: "Araçların ortalama hızı", birim: "km/sa", enAz: 40 }, [{ ad: "ortalama", renk: "#2a78d6" }]);
const gTeslim = canliGrafik(gk, { baslik: "Botların toplam teslimatı", birim: "teslimat", enAz: 4 }, [{ ad: "teslimat", renk: "#008300" }]);
const gRota = canliGrafik(gk, { baslik: "Bot rota değişimi ve düşme (toplam)", birim: "kez", enAz: 4 }, [{ ad: "rota değişimi", renk: "#2a78d6" }, { ad: "düşme", renk: "#e34948" }]);
setInterval(() => {
  if (!sehirAcik || !durum || durum.durdu) return;
  const o = durum.olcum;
  gArac.ekle([o.arac]); gHiz.ekle([o.ortHiz]); gTeslim.ekle([o.teslim]); gRota.ekle([o.rotaDegisimi, o.dusme]);
}, 1000);

dinle("olay", (o) => akisEkle($("olaylar"), o.metin, o.sinif, 5));
let sonTablo = 0, ilk = true;
dinle("sehir", (d) => {
  durum = d;
  if (ilk) { ilk = false; kaydiracKur(d.ayar); }
  ciz();
  if (Date.now() - sonTablo > 600) {
    sonTablo = Date.now();
    $("botSatir").replaceChildren(...d.botlar.map((b) => el("tr", {}, el("td", {}, el("b", { style: `color:${RENK[b.takim]}` }, `${b.no} · ${TAKIM[b.takim]}`)),
      el("td", {}, b.dustu ? "düştü, bekliyor" : ASAMA[b.asama] + (b.adres !== null ? ` (adres ${b.adres})` : "")), el("td", {}, `${Math.round(b.hiz)} km/sa`), el("td", {}, String(b.teslim)))));
  }
});

sunumKur(bilgi, [
  { ad: "Sürüş ve fizik", aciklama: "Motoru kendiniz sürün; zemin, deprem, düşme ve fizik ayarları tuşlarla.", goster: ["tuslar", "surus"] },
  { ad: "Canlı şehir: trafik, bot, rota", aciklama: "Bir yola tıklayıp kapatın: rota süresi ve botların yolu nasıl değişiyor? Araç ve bot ayarlarını canlı değiştirin.", goster: ["arac", "sehir", "grafik"] },
], {
  sonIslem: true,
  senaryolar: senaryoSunumu(),
  secildi(goster) {
    sehirAcik = goster.includes("sehir");
    if (goster.includes("surus") && !f.hasAttribute("src")) yukle();
    if (!goster.includes("surus") && f.hasAttribute("src")) f.removeAttribute("src");
  },
});
