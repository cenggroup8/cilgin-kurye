// A number whose digits roll like the counter of a petrol pump. It is used for the points at
// the top of the game screen and on the end screen. Only CSS moves the digits (hud.css).

import { el, setAttribute } from "../dom.ts";
import { wheelDigits } from "./hud-model.ts";

const WHEELS = 5;

export function createCounter(doc: Document): { node: HTMLElement; show(value: number): void } {
  const node = el(doc, "span", { class: "hud-counter", "aria-hidden": "true" });
  const wheels = Array.from({ length: WHEELS }, () => {
    const wheel = el(doc, "span", { class: "hud-wheel" });
    const strip = el(doc, "span", { class: "hud-wheel-strip" }, "0\n1\n2\n3\n4\n5\n6\n7\n8\n9");
    wheel.append(strip);
    node.append(wheel);
    return { wheel, strip };
  });
  return {
    node,
    show(value) {
      const digits = wheelDigits(value, WHEELS);
      setAttribute(node, "data-digits", String(digits.filter((digit) => digit !== null).length));
      digits.forEach((digit, place) => {
        const { wheel, strip } = wheels[place]!;
        setAttribute(wheel, "data-used", digit === null ? "false" : "true");
        setAttribute(strip, "style", `--digit:${digit ?? 0}`);
      });
    },
  };
}
