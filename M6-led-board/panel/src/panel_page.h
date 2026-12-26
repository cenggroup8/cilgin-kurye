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
.tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}.tabs button{padding:14px 4px}
.list{display:grid;gap:6px}.list button{text-align:left;padding:12px}
.card{background:#1a212c;border-radius:10px;padding:12px;margin:12px 0}.card div{margin:6px 0;font-size:18px}.card small,.card p{color:#8d99ab;font-size:13px}
input[type=text],input[type=password]{width:100%;box-sizing:border-box;margin-top:6px;background:#1a212c;color:inherit;border:1px solid #2c3646;border-radius:10px;padding:10px;font:inherit}
input[type=number]{background:#1a212c;color:inherit;border:1px solid #2c3646;border-radius:10px;padding:8px;font:inherit;min-width:0}
table{width:100%;border-collapse:collapse}td{padding:6px 0;border-bottom:1px solid #222b38}td+td{text-align:right}
.note{font-size:13px;color:#8d99ab}.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 4px 0 10px}
#board text{font:600 22px system-ui;fill:#e8ecf2}#board .cnt{font:13px system-ui;fill:#8d99ab}
@keyframes pop{from{r:70;opacity:1}to{r:18;opacity:0}}.pop{animation:pop .7s ease-out forwards}
</style></head><body>
<h1>Çılgın Kurye · Tahta Paneli</h1><div id="link">bağlanıyor…</div>
<div class="tabs"><button data-tab="show" class="on">Gösterim</button><button data-tab="game">Oyun</button><button data-tab="tests">LED testleri</button><button data-tab="imu">Sensörler</button></div>
<div id="tab-show">
<h2>Mod</h2><div class="row">
<button data-mode="serbest">Sakin dolaşım</button>
<button data-mode="yaris">Teslimat yarışı</button>
<button data-mode="kapali">Söndür</button></div>
<h2>Oyun sunucusu</h2>
<div class="card"><div id="s-state">-</div><small id="s-info"></small></div>
<button id="srv" style="width:100%">Sunucu modu: kapalı</button>
<h2>Wi-Fi ağı</h2>
<p class="note" style="margin-top:0">Sunucunun bilgisayarının bağlı olduğu ağa dokun. Tahta sunucuyu kendisi bulur ve ağı hatırlar; bir daha şifre istemez. Bağlanırken bu sayfa birkaç saniye kopabilir.</p>
<div class="list" id="nets"></div>
<button id="n-scan" style="width:100%;margin-top:8px">Ağları tara</button>
<details style="margin-top:8px"><summary class="note">Listede yok mu? Elle yaz, yedek adres</summary>
<input type="text" id="s-ssid" placeholder="Wi-Fi adı" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
<input type="password" id="s-pass" placeholder="Wi-Fi şifresi" autocomplete="off">
<button id="s-save" style="width:100%;margin-top:8px">Bağlan</button>
<input type="text" id="s-host" placeholder="Yedek sunucu adresi (boş olabilir, ör. 192.168.1.20)" autocomplete="off">
<button id="s-hsave" style="width:100%;margin-top:8px">Yedek adresi kaydet</button>
<p class="note">Yedek adres genelde gerekmez: yalnız ağ, tahtanın sunucuyu aramasına izin vermiyorsa (5 sn sonra denenir).</p></details>
<h2>Deprem</h2>
<label>Güç <b id="v-guc">7</b></label><input type="range" id="guc" min="1" max="10" value="7">
<p style="font-size:13px;color:#8d99ab">Merkez için bölgeye dokun. Üst taraf kuzey: tahtaya güç kaynağı sağında kalacak şekilde bak.</p>
<div class="row" id="zones"></div>
<div class="row" style="margin-top:8px"><button id="stopq" style="grid-column:1/-1">Depremi durdur</button></div>
<h2>Motorlar</h2>
<div class="row" style="grid-template-columns:1fr 1fr"><button id="motor">Motorlar: kapalı</button><button id="mtest">Motoru test et (3 sn)</button></div>
<label>Motor gücü <b id="v-motorGuc"></b></label><input type="range" id="motorGuc" min="20" max="100" step="5">
<p class="note">Anahtar açıkken her deprem tahtayı da titretir. Test düğmesi anahtardan bağımsız çalışır. Titreşim sırasında ve 1 sn sonrasında vuruş algılanmaz; deprem kendini tetiklemez.</p>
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
<div id="tab-imu" hidden>
<h2>Vuruş yeri</h2>
<svg id="board" viewBox="-40 -40 730 730" style="width:100%;background:#1a212c;border-radius:10px"></svg>
<div class="card"><div id="h-main">Henüz vuruş yok</div><small id="h-detail">Tahtaya vur.</small></div>
<h2>Canlı sarsıntı</h2>
<canvas id="chart" width="520" height="170" style="width:100%;background:#1a212c;border-radius:10px"></canvas>
<div class="note"><span class="sw" style="background:#f97316;margin-left:0"></span>A (sağ üst)<span class="sw" style="background:#38bdf8"></span>B (sol alt) · kesikli çizgi: eşik · <span id="hz">-</span></div>
<h2>Sensörler</h2><table id="imu"></table>
<h2>Kalibrasyon</h2>
<div class="card" style="margin-top:0"><div id="cal-state" style="font-size:16px"></div>
<p>Haritada bir hedefe dokun (sarı olur), sonra tahtada o noktaya 4-5 kez vur. Her hedef için tekrarla; 9 hedefin hepsi en iyisi. En az 2 hedefte toplam 3 vuruş olunca yer kalibrasyondan bulunur. Kalibrasyonsuz tahmin yalnız sağ üst - sol alt köşegeni üzerindedir. Kayıtlar kart kapanınca da kalır.</p></div>
<div class="row"><button id="cal-off">Kaydı durdur</button><button id="cal-one">Bu hedefi sil</button><button id="cal-all">Hepsini sil</button></div>
<h2>Algılama</h2>
<label>Hassasiyet: eşik = gürültü × <b id="v-hass"></b></label><input type="range" id="hass" min="3" max="20" step="0.5">
<label>En küçük eşik <b id="v-min"></b></label><input type="range" id="min" min="0.02" max="1" step="0.01">
<p class="note">Kendiliğinden vuruş görünüyorsa eşikleri büyüt, hafif vuruşlar kaçıyorsa küçült.</p>
<div class="row" style="grid-template-columns:1fr 1fr"><button id="qon">Vuruşta deprem</button><button id="swap">Köşeleri değiştir</button></div>
<p class="note">Sağ üste vurunca nokta sol altta çıkıyorsa "Köşeleri değiştir"e bas (0x68 ile 0x69'un yeri değişir, kalibrasyon silinir).</p>
</div>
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
const $=id=>document.getElementById(id), sliders=['parlaklik','hiz','kurye','motorGuc'];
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
  for(const n of ['show','game','tests','imu']) $('tab-'+n).hidden=b.dataset.tab!==n;
  if(b.dataset.tab==='imu') imuPoll();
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
$('srv').onclick=()=>call('/sunucu?ac='+($('srv').classList.contains('on')?0:1));
// Ağ seçmek oyuna bağlanmak demek: sunucu modu da açılır.
const join=(ad,sifre)=>call('/sunucu?ac=1&ssid='+encodeURIComponent(ad)+'&sifre='+encodeURIComponent(sifre));
$('s-save').onclick=()=>{if($('s-ssid').value.trim()){join($('s-ssid').value.trim(),$('s-pass').value);$('s-pass').value='';}};
$('s-hsave').onclick=()=>call('/sunucu?yedek='+encodeURIComponent($('s-host').value.trim()));
let netKey='',openNet='',srv={};
function drawNets(list){
  const key=JSON.stringify([list.map(n=>[n.ad,n.kilit,n.kayitli,n.rssi?1:0]),srv.ssid,srv.wifi]);
  if(key===netKey||(openNet&&list.some(n=>n.ad===openNet)))return; // şifre yazılırken liste yerinden oynamasın
  netKey=key;$('nets').replaceChildren(...list.map(netRow));
}
function netRow(n){
  const box=document.createElement('div'),b=document.createElement('button'),here=n.ad===srv.ssid&&srv.wifi==='bagli';
  b.style.width='100%';b.classList.toggle('on',here);
  b.textContent=n.ad+(here?' · bağlı':n.kayitli?' · kayıtlı':n.kilit?' 🔒':'')+(n.rssi?'':' · şu an görünmüyor');
  box.append(b);
  const ask=()=>{
    openNet=n.ad;
    const i=document.createElement('input'),ok=document.createElement('button');
    i.type='password';i.placeholder=n.ad+' şifresi';i.autocomplete='off';
    ok.textContent='Bağlan';ok.style.cssText='width:100%;margin-top:6px';
    ok.onclick=()=>{openNet='';netKey='';join(n.ad,i.value);box.replaceChildren(b);};
    i.onkeydown=e=>{if(e.key==='Enter')ok.click();};
    box.replaceChildren(b,i,ok);i.focus();
  };
  b.onclick=()=>{
    if(openNet===n.ad){openNet='';netKey='';box.replaceChildren(b);return;}
    if(here)return;
    if(!n.kilit||n.kayitli)join(n.ad,'');else ask();
  };
  if(n.kayitli){
    const row=document.createElement('div');row.style.cssText='display:flex;gap:16px;margin-top:4px';
    for(const [t,f] of [['Şifreyi değiştir',ask],['Unut',()=>{if(confirm(n.ad+' unutulsun mu?')){netKey='';call('/sunucu?unut='+encodeURIComponent(n.ad));}}]]){
      const a=document.createElement('button');a.textContent=t;a.style.cssText='padding:4px 0;border:0;background:none;font-size:13px;color:#8d99ab;text-decoration:underline';a.onclick=f;row.append(a);
    }
    box.append(row);
  }
  return box;
}
let netTimer=null;
async function nets(scan){
  clearTimeout(netTimer);
  let wait=5000;
  try{
    const r=await fetch('/aglar'+(scan?'?tara=1':''),{signal:AbortSignal.timeout?AbortSignal.timeout(3000):undefined});
    if(!r.ok)throw 0;
    const s=await r.json();
    $('n-scan').textContent=s.tarama?'Taranıyor…':'Ağları tara';$('n-scan').disabled=!!s.tarama;
    if(s.tarama)wait=1000;
    drawNets(s.aglar);
  }catch(e){wait=2000;}
  netTimer=setTimeout(nets,wait);
}
$('n-scan').onclick=()=>nets(true);
let srvFilled=false;
const LINK={araniyor:'Sunucu aranıyor',baglaniyor:'Sunucuya bağlanıyor',bagli:'Sunucuya bağlı'};
function renderServer(v){
  $('srv').classList.toggle('on',!!v.on);
  $('srv').textContent='Sunucu modu: '+(v.on?'açık':'kapalı');
  srv=v;
  const wifi=(v.wifi==='ayarlanmadi'?'Wi-Fi seçilmedi':v.wifi==='bagli'?'Wi-Fi: '+v.ssid+' ('+v.ip+')':v.wifi==='araniyor'?'Kayıtlı ağlar aranıyor…':'Wi-Fi: '+v.ssid+' bağlanıyor…')+
    (v.sorun?' · Son denemede '+({'sifre yanlis olabilir':'şifre yanlış olabilir','ag bulunamadi':'ağ bulunamadı'}[v.sorun]||'bağlanılamadı'):'');
  $('s-state').textContent=!v.on?'Kapalı (tahta kendi gösterimini oynatır)':v.wifi!=='bagli'?wifi:LINK[v.bag]+(v.bag==='bagli'&&v.faz>=0?' · '+PHASE[v.faz]:'');
  $('s-info').textContent=v.on?wifi+(v.yedek?' · yedek '+v.yedek:'')+' · alınan durum '+v.durumSayisi:wifi;
  if(!srvFilled){srvFilled=true;$('s-host').value=v.yedek;}
}
$('motor').onclick=()=>call('/ayar?motor='+($('motor').classList.contains('on')?0:1));
$('mtest').onclick=()=>call('/ayar?motorTest='+($('mtest').classList.contains('on')?0:1));
function render(s){
  if(s.sunucu) renderServer(s.sunucu);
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
  $('motor').classList.toggle('on',!!s.motor);
  $('motor').textContent='Motorlar: '+(s.motor?'açık':'kapalı');
  $('mtest').classList.toggle('on',!!s.motorDon);
  $('mtest').textContent=s.motorDon?'Titreşiyor… (durdur)':'Motoru test et (3 sn)';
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
// --- sensörler ---
const NS='http://www.w3.org/2000/svg', W=650, ZN=['Kuzeybatı','Kuzey','Kuzeydoğu','Batı','Merkez','Doğu','Güneybatı','Güney','Güneydoğu'];
const COL=['#f97316','#38bdf8'];
function el(tag,attrs,parent){const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,attrs[k]);(parent||$('board')).appendChild(e);return e;}
el('rect',{x:0,y:0,width:W,height:W,fill:'none',stroke:'#4b5870','stroke-width':3,rx:6});
for(const k of [1,2]){el('line',{x1:W*k/3,y1:0,x2:W*k/3,y2:W,stroke:'#2c3646','stroke-dasharray':'8 8'});el('line',{x1:0,y1:W*k/3,x2:W,y2:W*k/3,stroke:'#2c3646','stroke-dasharray':'8 8'});}
el('line',{x1:W,y1:0,x2:0,y2:W,stroke:'#2c3646','stroke-width':2});
el('text',{x:W/2,y:-12,'text-anchor':'middle',class:'cnt'}).textContent='kuzey · 65 cm';
const tgt=[],tgtCnt=[];
for(let t=0;t<9;t++){
  const x=(t%3+.5)*W/3,y=(Math.floor(t/3)+.5)*W/3;
  const c=el('circle',{cx:x,cy:y,r:26,fill:'transparent',stroke:'#4b5870','stroke-width':3,style:'cursor:pointer'});
  el('line',{x1:x-8,y1:y,x2:x+8,y2:y,stroke:'#4b5870'});el('line',{x1:x,y1:y-8,x2:x,y2:y+8,stroke:'#4b5870'});
  tgtCnt.push(el('text',{x:x,y:y+46,'text-anchor':'middle',class:'cnt'}));
  c.onclick=()=>imuCall('hedef='+(imuState&&imuState.hedef===t?-1:t));
  tgt.push(c);
}
const sensMark=[[W,0],[0,W]].map(([x,y],i)=>{el('rect',{x:x-14,y:y-14,width:28,height:28,rx:4,fill:COL[i]});
  return el('text',{x:i?x+22:x-22,y:i?y-20:y+38,'text-anchor':i?'start':'end'});});
const hitLayer=el('g',{});
const hist=[[],[]],thr=[[],[]],N=150;
let imuState=null,lastHit=0,imuTimer=null;
function drawChart(){
  const c=$('chart'),x=c.getContext('2d'),w=c.width,h=c.height;
  x.clearRect(0,0,w,h);
  let top=0.1;for(const a of [...hist,...thr])for(const v of a)top=Math.max(top,v);top*=1.15;
  x.fillStyle='#8d99ab';x.font='12px system-ui';x.fillText(top.toFixed(2)+' g',4,12);
  for(let i=0;i<2;i++){
    const t=thr[i][thr[i].length-1];
    if(t!==undefined){x.strokeStyle=COL[i];x.globalAlpha=.6;x.setLineDash([5,5]);x.beginPath();x.moveTo(0,h-t/top*h);x.lineTo(w,h-t/top*h);x.stroke();x.setLineDash([]);x.globalAlpha=1;}
    x.strokeStyle=COL[i];x.lineWidth=2;x.beginPath();
    hist[i].forEach((v,k)=>{const px=w-(hist[i].length-1-k)*w/(N-1),py=h-v/top*h;k?x.lineTo(px,py):x.moveTo(px,py);});x.stroke();
  }
}
const f=(v,d)=>v.toFixed(d);
function renderImu(s){
  imuState=s;
  $('hz').textContent=f(s.hz,0)+' örnek/sn'+(s.sus?' · motorlar titretiyor, vuruş algılama bekliyor':'');
  const rows=[['Köşe','Sağ üst (A)','Sol alt (B)'],
    ['Adres / durum',...s.s.map(x=>'0x'+x.adr.toString(16)+(x.ok?' · bağlı':' · YOK'))],
    ['İvme X / Y / Z (g)',...s.s.map(x=>x.ok?x.a.map(v=>f(v,2)).join(' / '):'-')],
    ['Jiro X / Y / Z (°/sn)',...s.s.map(x=>x.ok?x.g.map(v=>f(v,1)).join(' / '):'-')],
    ['Sıcaklık',...s.s.map(x=>x.ok?f(x.t,1)+' °C':'-')],
    ['Vuruş eşiği',...s.s.map(x=>f(x.esik,3)+' g')],
    ['Okuma hatası',...s.s.map(x=>x.hata)]];
  $('imu').innerHTML=rows.map((r,i)=>'<tr>'+r.map((c,k)=>(i?'<td':'<th')+(k?' style="text-align:right"':' style="text-align:left"')+'>'+c+(i?'</td>':'</th>')).join('')+'</tr>').join('');
  s.s.forEach((x,i)=>{hist[i].push(x.sev);thr[i].push(x.esik);if(hist[i].length>N){hist[i].shift();thr[i].shift();}
    sensMark[i].textContent=(i?'B ':'A ')+'0x'+x.adr.toString(16)+(x.ok?'':' YOK');});
  drawChart();
  tgt.forEach((c,t)=>{const on=s.hedef===t;c.setAttribute('stroke',on?'#eab308':s.kal[t]?'#22c55e':'#4b5870');c.setAttribute('fill',on?'rgba(234,179,8,.18)':'transparent');
    tgtCnt[t].textContent=s.kal[t]?s.kal[t]+' vuruş':'';});
  const total=s.kal.reduce((a,b)=>a+b,0),pts=s.kal.filter(Boolean).length;
  $('cal-state').textContent=(s.hedef>=0?'Kayıt açık: '+ZN[s.hedef]+' hedefine vur':'Kayıt kapalı')+' · '+total+' vuruş, '+pts+' hedef';
  $('cal-off').disabled=$('cal-one').disabled=s.hedef<0;
  if(busy!=='hass'){$('hass').value=s.hass;$('v-hass').textContent=f(s.hass,1);}
  if(busy!=='min'){$('min').value=s.min;$('v-min').textContent=f(s.min,2)+' g';}
  $('qon').classList.toggle('on',!!s.deprem);
  $('qon').textContent='Vuruşta deprem: '+(s.deprem?'açık':'kapalı');
  hitLayer.innerHTML='';
  s.v.slice().reverse().forEach((v,k,arr)=>{
    const newest=k===arr.length-1,x=v.u*W,y=v.v*W,r=14+v.guc*4;
    el('circle',{cx:x,cy:y,r:r,fill:'#ef4444','fill-opacity':newest?.75:.12+.08*k/arr.length,stroke:newest?'#fff':'none','stroke-width':3},hitLayer);
    if(newest){el('text',{x:x,y:y+8,'text-anchor':'middle'},hitLayer).textContent=f(v.guc,1);
      if(v.id!==lastHit&&v.once<1500)el('circle',{cx:x,cy:y,r:18,fill:'none',stroke:'#ef4444','stroke-width':4,class:'pop'},hitLayer);}
  });
  const h=s.v[0];
  if(h){
    lastHit=h.id;
    $('h-main').textContent='Güç '+f(h.guc,1)+' · '+f(h.u*65,0)+' × '+f(h.v*65,0)+' cm · '+ZN[h.bolge];
    const ratio=h.enerji[1]>0?h.enerji[0]/h.enerji[1]:0;
    $('h-detail').textContent=(h.kal?'Kalibrasyondan':'Köşegen tahmini')+' · güven '+f(h.guven,2)+' · '+f(h.once/1000,1)+' sn önce · tepe A '+f(h.tepe[0],2)+' g, B '+f(h.tepe[1],2)+
      ' g · enerji A/B '+f(ratio,2)+' · ilk varış A '+(h.varis[0]<0?'-':h.varis[0]+' ms')+', B '+(h.varis[1]<0?'-':h.varis[1]+' ms')+' · ilk eğilme A ['+h.egim[0].map(v=>f(v,2))+'] B ['+h.egim[1].map(v=>f(v,2))+'] °';
  }
}
async function imuCall(q){
  try{const r=await fetch('/vurus'+(q?'?'+q:''),{signal:AbortSignal.timeout?AbortSignal.timeout(2000):undefined});
    if(!r.ok)throw 0;renderImu(await r.json());}catch(e){}
}
async function imuPoll(){
  clearTimeout(imuTimer);
  if($('tab-imu').hidden)return;
  await imuCall('');
  imuTimer=setTimeout(imuPoll,120);
}
for(const k of ['hass','min']){
  $(k).oninput=()=>{busy=k;$('v-'+k).textContent=k==='min'?f(+$(k).value,2)+' g':f(+$(k).value,1);};
  $(k).onchange=()=>{busy=null;imuCall(k+'='+$(k).value);};
}
$('cal-off').onclick=()=>imuCall('hedef=-1');
$('cal-one').onclick=()=>imuState&&imuState.hedef>=0&&imuCall('sil='+imuState.hedef);
$('cal-all').onclick=()=>confirm('Bütün kalibrasyon vuruşları silinsin mi?')&&imuCall('sil=-1&hedef=-1');
$('qon').onclick=()=>imuCall('deprem='+(imuState&&imuState.deprem?0:1));
$('swap').onclick=()=>confirm('0x68 ile 0x69 köşe değiştirecek ve kalibrasyon silinecek. Devam?')&&imuCall('takas='+(imuState&&imuState.takas?0:1));
poll();nets(true);
</script></body></html>)HTML";
