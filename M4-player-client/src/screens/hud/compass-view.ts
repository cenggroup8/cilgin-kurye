// The compass: a small 3D arrow that turns, and a short label for what it points to.
//
// The view only shows the angle it is given (from `compassAngle`) and does not
// compute anything. No angle (no target, no pose, a target too near) hides the
// arrow. The label does not stay in front of the road: it comes when the goal changes (a package
// taken or delivered) and goes after 2 s (screens.css). Only the wait at an empty store and "stop" stay.
// It shows no distance and no road. The DOM is written only when a value
// changed.
//
// The arrow is made of CSS only (no canvas, no second WebGL context): a tilted plane
// (`rotateX`), a turning layer (`rotateZ`) and three flat layers of the same shape at
// different heights (`translateZ`), so it looks like a thin solid arrow. The shape is
// cut with `clip-path` on the three leaf layers only: Safari draws a `clip-path` on an
// element with `preserve-3d` flat. If the layers flicker on a phone, drop the middle
// layer in screens.css (`.hud-compass-layer[data-layer="mid"]`) and use two.

import { el } from "../dom.ts";
import { TEXT } from "../texts.ts";

export interface CompassViewState {
  /** Degrees, 0 = straight ahead, positive = right. null = no arrow. */
  angleDeg: number | null;
  /** With a package the arrow points to the delivery point, without one to the store. */
  hasPackage: boolean;
  /** Waiting at the store for a package: seconds until it comes (0 = none comes any more). Default null. */
  waitSeconds?: number | null;
  /** In the depot, still rolling: stop to get the package. Default false. */
  stop?: boolean;
  /** False hides the arrow (the admin has it off); the label that says where to go stays. Default true. */
  visible?: boolean;
}

export interface CompassView {
  update(state: CompassViewState): void;
  destroy(): void;
}

/** One decimal, and never "-0.0": the style text changes only when the arrow really moves. */
function fixed(degrees: number): string {
  const rounded = Math.round(degrees * 10) / 10;
  return (rounded === 0 ? 0 : rounded).toFixed(1);
}

export function createCompassView(root: HTMLElement): CompassView {
  const doc = root.ownerDocument;
  const box = el(doc, "div", { class: "hud-compass", role: "img" });
  const stage = el(doc, "div", { class: "hud-compass-stage" });
  const tilt = el(doc, "div", { class: "hud-compass-tilt" });
  const arrow = el(doc, "div", { class: "hud-compass-arrow", "data-hidden": "true" });
  for (const layer of ["base", "mid", "top"]) arrow.append(el(doc, "div", { class: "hud-compass-layer", "data-layer": layer }));
  tilt.append(arrow);
  stage.append(tilt);
  const label = el(doc, "span", { class: "hud-compass-label" });
  box.append(stage, label);
  root.append(box);

  let stageHidden: boolean | null = null;
  let arrowHidden: boolean | null = null;
  let arrowStyle: string | null = null;
  let labelText: string | null = null;
  let beat = 0;

  function show(state: CompassViewState): void {
    const { hasPackage } = state;
    // A number that is not finite is the same as no angle.
    const angle = typeof state.angleDeg === "number" && Number.isFinite(state.angleDeg) ? state.angleDeg : null;

    if (stageHidden !== (state.visible === false)) {
      stageHidden = state.visible === false;
      stage.setAttribute("data-hidden", stageHidden ? "true" : "false");
    }
    if (arrowHidden !== (angle === null)) {
      arrowHidden = angle === null;
      arrow.setAttribute("data-hidden", arrowHidden ? "true" : "false");
    }
    if (angle !== null) {
      const style = `transform: rotateZ(${fixed(angle)}deg)`;
      if (style !== arrowStyle) {
        arrowStyle = style;
        arrow.setAttribute("style", style);
      }
    }
    const wait = hasPackage ? null : state.waitSeconds ?? null;
    const stop = !hasPackage && wait === null && state.stop === true;
    const text = hasPackage ? TEXT.hud.compassDelivery : stop ? TEXT.hud.packageStop : wait === null ? TEXT.hud.compassPackage : TEXT.hud.packageWait(wait);
    if (labelText !== text) {
      labelText = text;
      label.setAttribute("data-wait", wait === null && !stop ? "false" : "true");
      box.setAttribute("aria-label", text);
      label.textContent = text;
      // Two names of the same animation, in turns, start it again for every new goal.
      beat = beat === 1 ? 2 : 1;
      label.setAttribute("data-beat", String(beat));
    }
  }
  show({ angleDeg: null, hasPackage: false, visible: false }); // nothing flashes before the first state

  return {
    update: show,
    destroy() {
      box.remove();
    },
  };
}
