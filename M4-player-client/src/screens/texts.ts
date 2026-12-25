// All words the screens show, in one place, so a language change touches one file.

export const TEXT = {
  join: {
    title: "Oyuna katıl",
    name: "Adın",
    code: "Oyun kodu",
    button: "Katıl",
    busy: "Katılıyor…",
    nameEmpty: "Adını yaz.",
    codeInvalid: "Oyun kodu 6 haneli.",
  },
  refusal: {
    bad_code: "Oyun kodu yanlış. Ekrandaki numarayı kontrol et.",
    full: "Oyun dolu.",
    bad_hello: "Katılınamadı. Sayfayı yenileyip tekrar dene.",
  },
  lobby: {
    title: "Takımını seç",
    waiting: "Oyunun başlaması bekleniyor…",
    full: "Dolu",
    yours: "Senin takımın",
  },
  countdown: {
    title: "Hazır ol",
    go: "Başla!",
    unknown: "…",
  },
  end: {
    title: "Oyun bitti",
    wins: (team: string) => `${team} kazandı!`,
    draw: (teams: string) => `Berabere: ${teams}`,
    and: "ve",
    winner: "Kazanan",
    yours: "Senin takımın",
  },
  hud: {
    timeLabel: "Süre",
    speedLabel: "Hız",
    speedUnit: "km/sa",
    penalty: (seconds: number) => `Düştün. ${seconds} sn bekle`,
    scoreToast: (points: number) => `+${points}`,
    connectionLost: "Bağlantı koptu. Yeniden deneniyor…",
    findMe: "Beni bul",
    findMeWait: (seconds: number) => `Beni bul ${seconds} sn`,
    rotateWarning: "Telefonu yan çevir",
    // The arrow points to the store while the player has no package, and to the delivery point with one.
    compassPackage: "Mağaza",
    compassDelivery: "Teslimat noktası",
    packageYes: "Paket sende",
    packageNo: "Paket yok",
    yourTeam: "Takımın",
    teamIntro: (team: string) => `${team} takımdasın`,
    rank: (place: number) => `${place}. sırada`,
    packagePicked: "Paket alındı",
    delivered: "Teslim edildi",
    deliveredWith: (points: number) => `Teslim edildi +${points}`,
  },
} as const;
