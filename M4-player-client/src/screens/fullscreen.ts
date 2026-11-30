const browsers = [
  ['Samsung Internet', /SamsungBrowser\//],
  ['Microsoft Edge', /Edg(?:A|iOS)?\//],
  ['Opera', /(?:OPR|OPT)\//],
  ['Firefox', /(?:Firefox|FxiOS)\//],
  ['Chrome', /(?:Chrome|CriOS)\//],
  ['Safari', /Version\/.*Safari\//],
] as const;

export function fullscreenHelpText(userAgent: string, appleMobile: boolean): string {
  const browser = browsers.find(([, token]) => token.test(userAgent))?.[0];
  const android = /\bAndroid\b/.test(userAgent);
  const inApp = /\bwv\b|Instagram|FBAN|FBAV/.test(userAgent);
  const safariInstall = 'Safari’de Paylaş → Ana Ekrana Ekle. Varsa Web Uygulaması Olarak Aç’ı seç, sonra oyunu ana ekrandaki simgeden aç.';

  if (appleMobile) {
    if (inApp) return 'Bağlantıyı uygulama içinden Safari’ye aktar. ' + safariInstall;
    if (browser === 'Chrome') {
      return 'Chrome’da Paylaş → Ana Ekrana Ekle. Seçenek görünmüyorsa Safari’de aynı adımları izle. Oyunu ana ekrandaki simgeden aç.';
    }
    if (browser && browser !== 'Safari') return `${browser} tam ekrana geçemedi. ` + safariInstall;
    return safariInstall;
  }

  if (android) {
    if (inApp) return 'Uygulama içi tarayıcı tam ekrana geçemedi. Bağlantıyı Chrome’da açıp Tam ekran’a dokun.';
    if (browser === 'Chrome') {
      return 'Chrome tam ekrana geçemedi. Bağlantıyı doğrudan Chrome’da açıp tekrar dene. ⋮ → Yükle ve kısayol oluştur → Yükle görünüyorsa oyunu ana ekrandan uygulama olarak açabilirsin.';
    }
    if (browser === 'Firefox') {
      return 'Firefox tam ekrana geçemedi. ⋮ → Yükle seçeneği görünüyorsa oyunu kurup ana ekrandaki simgeden aç.';
    }
    if (browser === 'Samsung Internet') {
      return 'Samsung Internet tam ekrana geçemedi. Adres çubuğunda uygulama ekleme simgesi görünüyorsa oyunu ana ekrana ekle.';
    }
    return `${browser ?? 'Bu tarayıcı'} tam ekrana geçemedi. Bağlantıyı Chrome’da açıp Tam ekran’a dokun.`;
  }

  return `${browser ?? 'Bu tarayıcı'} tam ekrana geçemedi. Bağlantıyı ayrı bir tarayıcı sekmesinde açıp tekrar dene.`;
}

function device() {
  const { userAgent, platform, maxTouchPoints, standalone } = navigator as Navigator & { standalone?: boolean };
  const appleMobile = /\bi(?:Phone|Pad|Pod)\b/.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1) || standalone !== undefined;
  return { userAgent, appleMobile, installed: standalone === true || matchMedia('(display-mode: standalone)').matches };
}

export function homeScreenHelp(): string | undefined {
  const { userAgent, appleMobile, installed } = device();
  if (installed) return undefined;
  if (appleMobile) return fullscreenHelpText(userAgent, true).replace(/^.*tam ekrana geçemedi\. /, '');
  if (/\bAndroid\b/.test(userAgent)) {
    return 'Oyunu Chrome’da aç. ⋮ → Ana ekrana ekle bölümünden yükle, sonra ana ekrandaki oyun simgesine dokun.';
  }
}

export function bindFullscreen(button: HTMLButtonElement, help: HTMLElement): () => void {
  const { userAgent, appleMobile, installed } = device();

  function showHelp(visible: boolean) {
    help.hidden = !visible;
    button.setAttribute('aria-expanded', String(visible));
  }

  button.hidden = installed;
  button.addEventListener('click', async () => {
    if (!help.hidden) {
      showHelp(false);
      return;
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (document.fullscreenEnabled && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        return;
      }
    } catch {
      // A browser may expose fullscreen while blocking it in this context.
    }
    help.textContent = fullscreenHelpText(userAgent, appleMobile);
    showHelp(true);
  });
  document.addEventListener('fullscreenchange', () => {
    button.textContent = document.fullscreenElement ? 'Tam ekrandan çık' : 'Tam ekran';
    showHelp(false);
  });
  return () => showHelp(false);
}
