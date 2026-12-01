// Panel sayfasi. Internet olmadan calisir: disaridan hicbir dosya yuklemez.
#pragma once
#include <Arduino.h>

const char PANEL_PAGE[] PROGMEM = R"HTML(<!doctype html>
<html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Çılgın Kurye Tahta</title>
<style>
body{margin:0;padding:16px;background:#10141b;color:#e8ecf2;font:16px system-ui,sans-serif;max-width:520px;margin:auto}
h1{font-size:20px;margin:0 0 4px}h2{font-size:13px;color:#8d99ab;text-transform:uppercase;margin:22px 0 8px}
#link{font-size:13px;color:#8d99ab}#link.bad{color:#ff7a7a}
.row{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
button{padding:16px 6px;border:1px solid #2c3646;border-radius:10px;background:#1a212c;color:inherit;font:inherit}
button.on{background:#2563eb;border-color:#2563eb}
label{display:flex;justify-content:space-between;margin-top:12px}
input[type=range]{width:100%}
button:disabled{opacity:.4}
.tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}
.list{display:grid;gap:6px}.list button{text-align:left;padding:12px}
.card{background:#1a212c;border-radius:10px;padding:12px;margin:12px 0}.card div{margin:6px 0;font-size:18px}.card small,.card p{color:#8d99ab;font-size:13px}
input[type=number]{background:#1a212c;color:inherit;border:1px solid #2c3646;border-radius:10px;padding:8px;font:inherit;min-width:0}
table{width:100%;border-collapse:collapse}td{padding:6px 0;border-bottom:1px solid #222b38}td+td{text-align:right}
</style></head><body>
<h1>Çılgın Kurye · Tahta Paneli</h1><div id="link">bağlanıyor…</div>
<div class="tabs"><button data-tab="show" class="on">Gösterim</button><button data-tab="game">Oyun</button><button data-tab="tests">LED testleri</button></div>
<div id="tab-show">
<h2>Mod</h2><div class="row">
<button data-mode="serbest">Sakin dolaşım</button>
<button data-mode="yaris">Teslimat yarışı</button>
<button data-mode="kapali">Söndür</button></div>
<h2>Deprem</h2>
<label>Güç <b id="v-guc">7</b></label><input type="range" id="guc" min="1" max="10" value="7">
<p style="font-size:13px;color:#8d99ab">Merkez için bölgeye dokun. Üst taraf kuzey: tahtaya güç kaynağı sağında kalacak şekilde bak.</p>
<div class="row" id="zones"></div>
<div class="row" style="margin-top:8px"><button id="stopq" style="grid-column:1/-1">Depremi durdur</button></div>
</div>
<div id="tab-game" hidden>
<h2>Oyun aşaması</h2><div class="card"><div id="g-state">Oyun modu kapalı</div><small id="g-score"></small></div>
<div class="row">
<button data-faz="0">Bekleme</button><button data-faz="1">Geri sayım</button><button data-faz="2">Oyun / Devam</button>
<button data-faz="3">Duraklat</button><button data-faz="5">Sunucu aranıyor</button><button data-win="-1">Bitir (puana göre)</button></div>
<h2>Kazananı seç</h2><div class="row" style="grid-template-columns:repeat(4,1fr)">
<button data-win="0">Mavi</button><button data-win="1">Yeşil</button><button data-win="2">Mor</button><button data-win="3">Sarı</button></div>
<h2>Anlık olaylar</h2><div class="row" style="grid-template-columns:1fr 1fr"><button id="findme">Beni bul</button><button id="knock">Motor düşür</button></div>
<h2>Engeller</h2><div class="row" id="tools">
<button data-tool="1" class="on">Yoğun trafik</button><button data-tool="2">Yol çalışması</button><button data-tool="3">Kaza</button>
<button data-tool="4">Su birikintisi</button><button data-tool="0">Sil</button><button id="clearobs">Hepsini sil</button></div>
<p style="font-size:13px;color:#8d99ab">Bir araç seç, sonra haritada yola dokun. Üst taraf kuzey. Engeller oyun ve duraklatma aşamalarında tahtada görünür.</p>
<svg id="map" viewBox="0 0 340 340" style="width:100%;background:#1a212c;border-radius:10px"></svg>
</div>
<div id="tab-tests" hidden>
<h2>Test seç</h2><div class="list" id="tests"></div>
<div id="player" hidden>
<div class="card"><b id="t-name"></b><div id="t-label"></div><small id="t-step"></small><p id="t-help"></p></div>
<div class="row"><button id="prev">◀ Geri</button><button id="play">Durdur</button><button id="next">İleri ▶</button></div>
<div id="probe" hidden><div class="row" style="margin-top:8px"><button data-chain="0">Zincir A (yatay)</button><button data-chain="1">Zincir B (dikey)</button><input id="goto" type="number" inputmode="numeric" min="0" placeholder="LED no + Enter"></div></div>
<div class="row" style="margin-top:8px"><button id="closet" style="grid-column:1/-1">Testi kapat</button></div>
</div></div>
<h2>Ayarlar</h2>
<label>Parlaklık <b id="v-parlaklik"></b></label><input type="range" id="parlaklik" min="5" max="100" step="5">
<label>Hız <b id="v-hiz"></b></label><input type="range" id="hiz" min="10" max="400" step="10">
<label>Kurye sayısı <b id="v-kurye"></b></label><input type="range" id="kurye" min="1" max="16">
<h2>Durum</h2><table>
<tr><td>Kare hızı</td><td id="fps">-</td></tr>
<tr><td>Tahmini LED akımı</td><td id="ma">-</td></tr>
<tr><td>Bağlı cihaz</td><td id="cihaz">-</td></tr>
<tr><td>Açık kalma süresi</td><td id="sure">-</td></tr>
<tr><td>Boş bellek</td><td id="bellek">-</td></tr>
<tr><td>Puanlar (mavi/yeşil/mor/sarı)</td><td id="puan">-</td></tr></table>
<script>
const $=id=>document.getElementById(id), sliders=['parlaklik','hiz','kurye'];
let busy=null;
const TESTS=[
['1 · Tek renk','Her yerde aynı renk olmalı. Sönük ya da farklı LED arızalıdır. Beyazın uzak uçta sararması voltaj düşmesidir.'],
['2 · Zincirler','Her şerit baştan sona tek renk olmalı.'],
['3 · Şeritler tek tek','Yalnız yazan şerit yanmalı. Yeşil uç veri girişi, kırmızı uç son.'],
['4 · Renk geçişi','Ters giden şeridin yönü yanlıştır.'],
['5 · Yollar tek tek','Yalnız bir yol yanar: batı/kuzey ucu kırmızı, diğer ucu mavi.'],
['6 · Kavşaklar','Işık yalnız kesişim noktasında olmalı.'],
['7 · Depolar','Dört köşe kendi renginde yanar.'],
['8 · Yürüyen nokta','Nokta atlamadan ilerlemeli. Takıldığı yerde bağlantı sorunu vardır.'],
['9 · Şerit sınırları','4 ışık olmalı: kırmızı ve yeşil bir şeridin sonunda, mavi ve beyaz sonrakinin başında. 5. ışık kopya LED demektir (6. adımda biliniyor).'],
['0 · Tek LED','Haritaya bakmadan, seçilen numaradaki tek LED yanar.']];
TESTS.forEach((t,i)=>{
  const b=document.createElement('button');b.textContent=t[0];b.className='tst';
  b.onclick=()=>call('/test?sec='+i);$('tests').appendChild(b);
});
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('on',x===b));
  for(const n of ['show','game','tests']) $('tab-'+n).hidden=b.dataset.tab!==n;
});
const PHASE=['Bekleme salonu','Geri sayım','Oyun sürüyor','Duraklatıldı','Oyun bitti','Sunucu aranıyor'];
const OBS=['#4b5870','#ff8a3d','#ff3b3b','#ff2d95','#46aaff'];
let tool=1,obstacles='0'.repeat(60);
const roads=[];
for(let i=0;i<60;i++){
  const h=i<30, r=h?Math.floor(i/5):Math.floor((i-30)/6), c=h?i%5:(i-30)%6;
  const x=20+c*60, y=20+r*60, p={x1:x,y1:y,x2:x+(h?60:0),y2:y+(h?0:60)};
  const line=(w,color)=>{const e=document.createElementNS('http://www.w3.org/2000/svg','line');
    for(const k in p)e.setAttribute(k,p[k]);e.setAttribute('stroke-width',w);e.setAttribute('stroke',color);$('map').appendChild(e);return e;};
  roads.push(line(7,OBS[0]));
  const hit=line(22,'transparent');
  hit.onclick=()=>call('/oyun?engel='+i+'&tur='+tool);
}
[[20,20,'#2563eb'],[320,20,'#22c55e'],[20,320,'#a855f7'],[320,320,'#eab308']].forEach(([x,y,f])=>{
  const e=document.createElementNS('http://www.w3.org/2000/svg','circle');
  e.setAttribute('cx',x);e.setAttribute('cy',y);e.setAttribute('r',10);e.setAttribute('fill',f);$('map').appendChild(e);});
document.querySelectorAll('[data-faz]').forEach(b=>b.onclick=()=>call('/oyun?faz='+b.dataset.faz));
document.querySelectorAll('[data-win]').forEach(b=>b.onclick=()=>call('/oyun?kazanan='+b.dataset.win));
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{tool=+b.dataset.tool;
  document.querySelectorAll('[data-tool]').forEach(x=>x.classList.toggle('on',x===b));});
$('findme').onclick=()=>call('/oyun?benibul=1');
$('knock').onclick=()=>call('/oyun?dusur=1');
$('clearobs').onclick=()=>call('/oyun?temizle=1');
$('prev').onclick=()=>call('/test?geri=1');
$('next').onclick=()=>call('/test?ileri=1');
$('play').onclick=()=>call('/test?oynat=1');
$('closet').onclick=()=>call('/test?kapat=1');
document.querySelectorAll('[data-chain]').forEach(b=>b.onclick=()=>call('/test?zincir='+b.dataset.chain));
$('goto').onchange=()=>{if($('goto').value!=='')call('/test?adim='+$('goto').value);};
['Kuzeybatı','Kuzey','Kuzeydoğu','Batı','Merkez','Doğu','Güneybatı','Güney','Güneydoğu'].forEach((n,i)=>{
  const b=document.createElement('button');b.textContent=n;b.className='zone';
  b.onclick=()=>call('/deprem?bolge='+i+'&guc='+$('guc').value);
  $('zones').appendChild(b);
});
$('guc').oninput=()=>$('v-guc').textContent=$('guc').value;
$('stopq').onclick=()=>call('/deprem?dur=1');
function render(s){
  const playing=s.oyun&&s.test<0&&s.mod!=='kapali';
  $('g-state').textContent=playing?PHASE[s.faz]+(s.faz===2||s.faz===3?' · '+Math.floor(s.kalan/60)+':'+String(s.kalan%60).padStart(2,'0'):''):'Oyun modu kapalı';
  $('g-score').textContent=playing?'Teslimat (mavi / yeşil / mor / sarı): '+s.oyunPuan.join(' / '):'Başlatmak için bir aşama seç.';
  document.querySelectorAll('[data-faz]').forEach(b=>b.classList.toggle('on',playing&&+b.dataset.faz===s.faz));
  obstacles=s.engel;
  roads.forEach((e,i)=>e.setAttribute('stroke',OBS[+obstacles[i]]));
  const on=s.test>=0;
  $('player').hidden=!on;
  document.querySelectorAll('.tst').forEach((b,i)=>b.classList.toggle('on',i===s.test));
  if(on){
    $('t-name').textContent=TESTS[s.test][0];$('t-help').textContent=TESTS[s.test][1];
    $('t-label').textContent=s.yazi;
    $('t-step').textContent=s.adimSayisi>1?'Adım '+(s.adim+1)+' / '+s.adimSayisi+(s.durdu?' · durdu':' · otomatik'):'';
    for(const id of ['prev','play','next']) $(id).disabled=s.adimSayisi<2;
    $('play').textContent=s.durdu?'Oynat':'Durdur';
    $('probe').hidden=s.test!==9;
    document.querySelectorAll('[data-chain]').forEach(b=>b.classList.toggle('on',+b.dataset.chain===s.zincir));
  }
  document.querySelectorAll('.zone').forEach(b=>b.disabled=!!s.deprem);
  document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on',s.test<0&&b.dataset.mode===s.mod));
  for(const k of sliders){ if(busy!==k){$(k).value=s[k];$('v-'+k).textContent=s[k]+(k==='kurye'?'':' %');} }
  $('fps').textContent=s.fps+' kare/sn';
  $('ma').textContent=(s.ma/1000).toFixed(2)+' A';
  $('cihaz').textContent=s.cihaz;
  $('sure').textContent=Math.floor(s.sure/60)+' dk '+(s.sure%60)+' sn';
  $('bellek').textContent=Math.round(s.bellek/1024)+' KB';
  $('puan').textContent=s.puan.join(' / ');
}
async function call(url){
  try{
    const r=await fetch(url,{signal:AbortSignal.timeout?AbortSignal.timeout(3000):undefined});
    if(!r.ok) throw 0;
    render(await r.json());
    $('link').textContent='bağlı';$('link').className='';
  }catch(e){$('link').textContent='karta ulaşılamıyor';$('link').className='bad';}
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>call('/ayar?mod='+b.dataset.mode));
for(const k of sliders){
  $(k).oninput=()=>{busy=k;$('v-'+k).textContent=$(k).value+(k==='kurye'?'':' %');};
  $(k).onchange=()=>{busy=null;call('/ayar?'+k+'='+$(k).value);};
}
async function poll(){await call('/durum');setTimeout(poll,1000);}
poll();
</script></body></html>)HTML";
