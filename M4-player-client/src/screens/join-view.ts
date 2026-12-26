// The join screen: name and game code.
//
// The view does not talk to the network. When the form is good it calls
// `onSubmit(name, code)`; the network client (M4-3) sends the hello and then
// tells this view about a refusal with `setRefusal`.

import { el } from "./dom.ts";
import { checkJoinForm, CODE_LENGTH, formErrorText, NAME_MAX, normalizeCode, refusalText } from "./join-form.ts";
import type { JoinRefusal } from "./placeholder-types.ts";
import { TEXT } from "./texts.ts";

const NAME = "Çılgın Kurye";

export interface JoinViewOptions {
  /** From `initialJoinValues`. */
  initialName: string;
  initialCode: string;
  installHelp?: string;
  onSubmit: (name: string, code: string) => void;
}

export interface JoinView {
  /** Shows why M2 refused the hello, or clears the message with null. */
  setRefusal(reason: JoinRefusal | null): void;
  /** Disables the button while we wait for the answer of M2. */
  setBusy(busy: boolean): void;
  destroy(): void;
}

export function createJoinView(root: HTMLElement, options: JoinViewOptions): JoinView {
  const doc = root.ownerDocument;
  const form = el(doc, "form", { class: "screen join-screen", novalidate: "" });
  const brand = el(doc, "header", { class: "join-brand" });
  const mark = el(doc, "img", { alt: NAME, src: "./cilgin-kurye.svg", width: "60", height: "60" });
  const wordmark = el(doc, "div");
  // Each letter has its place on the bow of the ribbon. The picture has the name for a screen reader.
  const ribbon = el(doc, "strong", { "aria-hidden": "true" });
  [...NAME].forEach((letter, index) => {
    const place = (index - (NAME.length - 1) / 2) / ((NAME.length - 1) / 2); // -1 (left) to 1 (right)
    ribbon.append(el(doc, "span", { style: `--place:${place.toFixed(3)};--bow:${(place * place).toFixed(3)}` }, letter));
  });
  wordmark.append(ribbon);
  brand.append(mark, wordmark);
  const title = el(doc, "h1", {}, TEXT.join.title);

  const nameLabel = el(doc, "label", { for: "join-name" }, TEXT.join.name);
  const nameInput = el(doc, "input", {
    id: "join-name",
    type: "text",
    maxlength: String(NAME_MAX),
    autocomplete: "nickname",
    autocapitalize: "words",
    enterkeyhint: "next",
  }) as HTMLInputElement;
  nameInput.value = options.initialName;

  const codeLabel = el(doc, "label", { for: "join-code" }, TEXT.join.code);
  const codeInput = el(doc, "input", {
    id: "join-code",
    type: "text",
    inputmode: "numeric",
    pattern: "[0-9]*",
    maxlength: String(CODE_LENGTH),
    autocomplete: "off",
    enterkeyhint: "go",
  }) as HTMLInputElement;
  codeInput.value = options.initialCode;

  const message = el(doc, "p", { class: "form-message", role: "alert" });
  const button = el(doc, "button", { type: "submit", class: "primary" }, TEXT.join.button) as HTMLButtonElement;

  form.append(brand, title, nameLabel, nameInput, codeLabel, codeInput, message, button);
  if (options.installHelp) {
    const tip = el(doc, 'details', { class: 'install-tip' });
    tip.append(el(doc, 'summary', {}, 'En iyi deneyim için oyunu ana ekrana ekle.'), el(doc, 'p', {}, options.installHelp));
    form.append(tip);
  }
  root.append(form);

  codeInput.addEventListener("input", () => {
    codeInput.value = normalizeCode(codeInput.value);
  });

  let busy = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    const check = checkJoinForm(nameInput.value, codeInput.value);
    if (!check.ok) {
      message.textContent = check.errors.map(formErrorText).join(" ");
      return;
    }
    message.textContent = "";
    options.onSubmit(check.name, check.code);
  });

  // The code came with the QR code: the player only has to type a name.
  if (options.initialCode !== "" && options.initialName === "") nameInput.focus();

  return {
    setRefusal(reason) {
      message.textContent = reason === null ? "" : refusalText(reason);
    },
    setBusy(value) {
      busy = value;
      button.disabled = value;
      button.textContent = value ? TEXT.join.busy : TEXT.join.button;
    },
    destroy() {
      form.remove();
    },
  };
}
