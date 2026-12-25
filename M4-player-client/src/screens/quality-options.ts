// "Grafik" in the ☰ menu: how much the phone draws. The choice is kept on the phone; "auto" is the
// start for everybody and says which level it uses now.

import type { QualityChoice, QualityLevel } from '../scene/quality.ts';

export const QUALITY_LABELS: Readonly<Record<QualityChoice, string>> = { auto: 'Otomatik', low: 'Düşük', medium: 'Orta', high: 'Yüksek' };

const HINTS: Readonly<Record<QualityLevel, string>> = {
  low: 'Telefonu en az ısıtan ayar.',
  medium: 'Görüntü ile pil arasında denge.',
  high: 'En güzel görüntü, telefonu daha çok ısıtır.',
};

export function qualityHint(choice: QualityChoice, level: QualityLevel): string {
  return choice === 'auto' ? `Telefon yavaşlarsa kendiliğinden düşer. Şu an: ${QUALITY_LABELS[level]}.` : HINTS[level];
}

/** Returns the function that shows the choice and the level that is drawn now. */
export function bindQualityOptions(box: HTMLElement, onChoice: (choice: QualityChoice) => void): (choice: QualityChoice, level: QualityLevel) => void {
  const hint = box.querySelector<HTMLElement>('p')!;
  const inputs = [...box.querySelectorAll<HTMLInputElement>('input[name="quality"]')];
  for (const input of inputs) input.addEventListener('change', () => { if (input.checked) onChoice(input.value as QualityChoice); });
  return (choice, level) => {
    for (const input of inputs) input.checked = input.value === choice;
    hint.textContent = qualityHint(choice, level);
  };
}
