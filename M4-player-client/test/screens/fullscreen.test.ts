import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fullscreenHelpText } from '../../src/screens/fullscreen.ts';

const android = 'Mozilla/5.0 (Linux; Android 15)';
const mobileChrome = `${android} AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36`;
const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15';

test('Android browsers get their own fallback and WebView points out to Chrome', () => {
  assert.match(fullscreenHelpText(mobileChrome, false), /Chrome.*Yükle ve kısayol oluştur/);
  assert.match(fullscreenHelpText(`${mobileChrome} SamsungBrowser/28.0`, false), /^Samsung Internet/);
  assert.match(fullscreenHelpText(`${android} Gecko/131.0 Firefox/131.0`, false), /^Firefox.*Yükle/);
  assert.match(fullscreenHelpText(`${mobileChrome} EdgA/131.0`, false), /^Microsoft Edge/);
  assert.match(fullscreenHelpText(`${mobileChrome} Instagram 2.0`, false), /^Uygulama içi tarayıcı.*Chrome/);
  assert.match(fullscreenHelpText(mobileChrome.replace('Android 15)', 'Android 15; wv)'), false), /^Uygulama içi tarayıcı.*Chrome/);
});

test('iOS browsers use the Share menu or point to Safari', () => {
  assert.match(fullscreenHelpText(`${iPhone} Version/26.0 Mobile/15E148 Safari/604.1`, true), /^Safari’de Paylaş.*Web Uygulaması Olarak Aç/);
  assert.match(fullscreenHelpText(`${iPhone} CriOS/131.0.0.0 Mobile/15E148 Safari/604.1`, true), /^Chrome’da Paylaş.*Safari/);
  assert.match(fullscreenHelpText(`${iPhone} FxiOS/131.0 Mobile/15E148 Safari/604.1`, true), /^Firefox.*Safari’de Paylaş/);
});

test('desktop and unidentified browsers can guide users to a regular tab', () => {
  assert.match(fullscreenHelpText('Chrome/131.0 Safari/537.36', false), /^Chrome.*ayrı bir tarayıcı sekmesinde/);
  assert.match(fullscreenHelpText('', false), /^Bu tarayıcı.*ayrı bir tarayıcı sekmesinde/);
});
