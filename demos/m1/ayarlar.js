// Her ayarın Türkçe adı, ne işe yaradığı ve neyi etkilediği.
// durum "m1": M1 bu ayarı kullanır. "gonderilir": M1 sınırı kontrol edip sahibine yollar.
export const GRUPLAR = { game: "Oyun", obstacles: "Engeller", players: "Oyuncular", physics: "Fizik", quake: "Deprem", net: "Telefon ağı", board: "LED tahtası" };
const ENGEL = { heavy_traffic: "Yoğun trafik", road_work: "Yol çalışması", accident: "Kaza", puddle: "Su birikintisi" };
const MODUL = { M2: "M2 (ağ)", M3: "M3 (fizik ve trafik)", M4: "M4 (telefon oyunu)", M6: "M6 (LED tahtası)" };

const SABIT = {
  "game.bots": ["Bot sayısı", "Maç başlarken boş kalan yerlerin en fazla kaçı botla doldurulur.", "Başlatınca kadroda kaç bot olacağı."],
  "game.penalty_s": ["Düşme cezası (saniye)", "Motoru düşen oyuncu bu kadar bekler. Paketi kaybolmaz.", "Düşen motorun ne zaman kaldırılacağı."],
  "game.delivery_base": ["Teslimat taban puanı", "Her teslimatın yoldan bağımsız sabit puanı.", "Takım puanları: puan = taban + ek puan × yol süresi."],
  "game.delivery_bonus": ["Saniye başı ek puan", "Adrese beklenen yol süresinin her saniyesi için eklenen puan.", "Uzak adreslerin ne kadar daha değerli olduğu."],
  "game.delivery_radius_m": ["Teslimat alanı (metre)", "Motor adrese bu kadar yaklaşıp durursa paket teslim edilir.", "Teslim etmenin ne kadar kolay olduğu."],
  "game.queue_size": ["Paket kuyruğunun boyu", "Bir takımın deposunda en fazla bu kadar paket bekler. Kuyruk doluyken gelen paket kaçar.", "Paketini geç alan takımın kaç paket kaçıracağı."],
  "game.queue_start": ["Başlangıçtaki paket sayısı", "Oyun başlarken her takımın kuyruğunda bekleyen paket.", "İlk kuryelerin beklemeden yola çıkıp çıkmayacağı. Sonraki oyunda geçerlidir."],
  "game.queue_every_s": ["Yeni paket aralığı (saniye)", "Her takımın kuyruğuna bu kadar saniyede bir yeni paket gelir.", "Oyundaki toplam paket sayısı ve kuryelerin depoda bekleyip beklemediği."],
  "game.team_size": ["Takım başına oyuncu (1 ya da 2)", "1: 4 kişilik, 2: 8 kişilik oyun. Yalnız lobide değişir.", "Takımların kaç kişide dolduğu ve kaç bot geldiği."],
  "game.compass": ["Telefondaki yön oku (0 kapalı, 1 açık)", "Telefonda mağazayı ya da teslimat noktasını gösteren ok. Oyun oksuz başlar.", "Hedefi bulmanın ne kadar kolay olduğu. Oku telefon (M4) çizer."],
  "physics.top_speed_mps": ["En yüksek motor hızı (m/s)", "Motorun düz yolda çıkabileceği en yüksek hız.", "Sürüş hızı ve teslimat süreleri."],
  "physics.grip": ["Yol tutuşu", "Normal yolda lastiğin tutuşu. Düşük değerde motor virajda kayar.", "Viraj alma ve kayma."],
  "physics.grip_puddle": ["Su birikintisinde tutuş", "Su birikintisinin üstündeki tutuş.", "Suda kayma."],
  "physics.fall_speed_mps": ["Düşme hızı sınırı (m/s)", "Çarpışma bu hızdan sertse motor düşer.", "Hangi çarpışmanın düşürdüğü."],
  "physics.npc_count": ["Araç sayısı", "Şehirde dolaşan, oyuncu olmayan araç sayısı.", "Trafiğin yoğunluğu."],
  "physics.npc_speed_mps": ["Araç hızı (m/s)", "Önü boş bir aracın hızı.", "Trafiğin akışı."],
  "physics.npc_hit_stop_s": ["Vurulan araç bekleme süresi (s)", "Motorun vurduğu araç bu kadar durur.", "Çarpışmadan sonra trafik."],
  "physics.bot_skill": ["Bot becerisi (0–1)", "0: yavaş ve geç tepki veren; 1: hızlı ve düzgün süren bot.", "Botların hızı, tepki süresi ve direksiyon titremesi."],
  "quake.strength": ["Deprem güç çarpanı", "Her depremin gücü bu sayıyla çarpılır.", "Depremin şiddeti."],
  "quake.min_magnitude": ["En küçük deprem gücü", "Daha zayıf bir deprem bu güce yükseltilir.", "Hafif bir vuruşun da herkese ulaşması."],
  "quake.radius_per_mag_m": ["Deprem alanı (güç başına metre)", "Güç arttıkça deprem alanının yarıçapı bu kadar büyür.", "Depremden etkilenen alan."],
  "quake.duration_s": ["Deprem süresi (s)", "Depremin ne kadar sürdüğü.", "Kaygan zeminin süresi."],
  "quake.road_close_s": ["Depremde yol kapanma süresi (s)", "Depremin kapattığı yolun kapalı kalma süresi.", "Rotaların ne kadar süre değiştiği."],
  "quake.grip": ["Depremde yol tutuşu", "Deprem alanı içindeki tutuş.", "Deprem sırasında kayma."],
  "obstacles.accident.speed_mps": ["Kaza yanında hız sınırı (m/s)", "Kazanın çevresindeki yavaş bölgede en yüksek hız.", "Kaza yanından geçiş hızı."],
  "obstacles.heavy_traffic.effect": ["Yoğun trafik etkisi (0–1)", "Yoğun trafik olan yola en fazla 8 ek araç eklenir ve bu araçlar en fazla %80 yavaşlar.", "O yoldaki araç sayısı ve hızı."],
  "board.state_hz": ["Tahtaya saniyede durum sayısı", "Sunucunun LED tahtasına saniyede kaç durum yolladığı.", "Tahtadaki görüntünün tazeliği ve ağ yükü."],
  "board.brightness": ["LED parlaklığı", "Tahtadaki LED'lerin parlaklığı.", "Tahtanın görünümü ve çektiği akım."],
  "board.max_ma": ["LED akım sınırı (mA)", "Tahtanın toplam LED akımı bu değeri geçmez.", "Güç kaynağını korumak için parlaklık kısılır."],
};
const KUYRUK = { delay_ms: ["eklenen gecikme (ms)", "Mesajlar bu kadar geç ulaşır."], jitter_ms: ["gecikme oynaması (ms)", "Gecikme her mesajda bu kadar ileri geri oynar."], loss_pct: ["kayıp olasılığı (%)", "Kaybolabilen mesajların bu kadarı yolda kaybolur."] };
const YON = { up: "sunucuya doğru", down: "sunucudan" };

export function acikla(p) {
  let ad, ne, etki, not = "";
  let m;
  if (SABIT[p.name]) [ad, ne, etki] = SABIT[p.name];
  else if ((m = /^obstacles\.(\w+)\.(rate_per_min|duration_s)$/.exec(p.name))) {
    const e = ENGEL[m[1]];
    if (m[2] === "duration_s") { ad = `${e}: yolda kalma süresi (s)`; ne = `Konan bir “${e.toLowerCase()}” engeli bu kadar sonra kendiliğinden kalkar.`; etki = "Engelin haritada ve yolda kalma süresi."; }
    else { ad = `${e}: kendiliğinden çıkma sıklığı (dakikada)`; ne = "Engelin admin koymadan, rastgele dakikada ortalama kaç kez çıkacağı. Hiçbir oyuncunun 40 metre yakınına ve aynı yerde aynı türün üstüne çıkmaz; duraklatınca çıkmaz."; etki = "Oyun sırasında kendiliğinden beliren engeller."; }
  } else if ((m = /^players\.(\d)\.(far_chance|speed_factor)$/.exec(p.name))) {
    if (m[2] === "far_chance") { ad = `Oyuncu ${m[1]}: uzak adres olasılığı (0–1)`; ne = "Bu oyuncu paket alınca adresin uzak yarıdan seçilme olasılığı."; etki = "Oyuncunun teslimat uzaklığı ve puanı."; }
    else { ad = `Oyuncu ${m[1]}: hız çarpanı`; ne = "Yalnız bu oyuncunun motorunun hızı bu sayıyla çarpılır."; etki = "Oyuncular arasında güç dengesi."; }
  } else if ((m = /^net\.(\d)\.fps_limit$/.exec(p.name))) {
    ad = `Oyuncu ${m[1]}: kare hızı sınırı`; ne = "Bu oyuncunun telefonunda ekranın saniyede en fazla kaç kare çizeceği (0: sınır yok)."; etki = "Telefondaki oyunun akıcılığı.";
  } else if ((m = /^(?:net\.(\d)|board)\.(up|down)\.(delay_ms|jitter_ms|loss_pct)$/.exec(p.name))) {
    const kim = m[1] === undefined ? "Tahta" : `Oyuncu ${m[1]}`;
    ad = `${kim}, ${YON[m[2]]}: ${KUYRUK[m[3]][0]}`; ne = `Deneme için ağı bilerek kötüleştirir. ${KUYRUK[m[3]][1]}`; etki = "Ağ koşulu; M2 uygular. Canlı etkisi M2 demosunda görülür.";
    if (m[1] !== undefined) not = "Ana daldaki M2 kodu ağ kötüleştirmeyi şu an yalnız tahta bağlantısına uygular.";
  } else [ad, ne, etki] = [p.name, p.label, ""];
  let durum = p.owner === "M1" ? "m1" : "gonderilir";
  return { ad, ne, etki, durum, not, modul: MODUL[p.owner] ?? "M1" };
}
