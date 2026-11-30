/**
 * Client-side prediction with server reconciliation.
 *
 * Checkbox mapping (issue #46):
 *   2 — instant button response   → update()
 *   4 — server reconciliation     → onServerState()
 *   5 — lerp / snap               → reconcile()
 *   6 — stop when fallen / paused → update() early-return
 */

import type { BikeState, Control, ServerState } from "./types.ts";
import { ControlBuffer } from "./control-buffer.ts";
import { stepBike, defaultBikeState } from "./stub-bike.ts";

/** Distance threshold: below this we lerp, above we snap. */
const SNAP_THRESHOLD = 3.0;

/** How fast the lerp blend catches up (0..1 per second). */
const BLEND_RATE = 10;

/** Fixed timestep the predictor uses to re-simulate controls. */
const SIM_DT = 1 / 30;

export class Predictor {
  /** The state the player currently sees (predicted + blended). */
  private display: BikeState;

  /** The last authoritative state from the server. */
  private authority: BikeState;

  /** Predicted state before blending (pure sim result). */
  private predicted: BikeState;

  private controls = new ControlBuffer();

  /** Time run with the newest control since it was sent; the server has not finished that tick yet. */
  private sinceTrack = 0;

  /** What is still to fade away after a server correction: drawn pose minus predicted pose. */
  private offset = { x: 0, z: 0, angle: 0 };

  constructor(initial?: BikeState) {
    const start = initial ?? defaultBikeState();
    this.display = { ...start };
    this.authority = { ...start };
    this.predicted = { ...start };
  }

  // ------------------------------------------------------------------
  // Checkbox 2 — instant button response
  // ------------------------------------------------------------------

  /**
   * Call every render frame.
   * Pushes the current input into the control buffer and advances the
   * predicted state so the bike reacts instantly.
   *
   * Returns the Control that should be sent to the server.
   */
  update(
    dt: number,
    throttle: number,
    brake: number,
    steer: number,
  ): Control | null {
    // Checkbox 6 — no prediction while fallen or paused
    if (this.display.fallen || this.display.paused) {
      return null;
    }

    const control = this.controls.add(throttle, brake, steer);

    this.advance(dt, control);
    return control;
  }

  /** Replay the same numbered input that was sent to the server. */
  track(control: Control): void {
    this.controls.track(control);
    this.sinceTrack = 0;
  }

  /** Follow the held input between sends without allocating new control numbers. */
  advance(dt: number, control: Control): void {
    this.predicted = stepBike(this.predicted, control, dt);
    this.sinceTrack += dt;
    const keep = Math.exp(-BLEND_RATE * dt);
    this.offset = { x: this.offset.x * keep, z: this.offset.z * keep, angle: this.offset.angle * keep };
    this.display = this.withOffset();
  }

  // ------------------------------------------------------------------
  // Checkbox 4 — server reconciliation
  // ------------------------------------------------------------------

  /**
   * Call when a new authoritative state arrives from the server.
   *
   * 1. Accept the server position as ground truth.
   * 2. Drop controls the server has already processed.
   * 3. Re-simulate remaining controls on top of the server state.
   * 4. Decide lerp vs snap (checkbox 5).
   */
  onServerState(server: ServerState): void {
    // store authority
    this.authority = {
      x: server.x,
      z: server.z,
      angle: server.angle,
      speed: server.speed,
      fallen: server.fallen,
      paused: server.paused,
    };

    // acknowledge processed controls
    this.controls.ackUpTo(server.lastSeq);

    // re-simulate unacknowledged controls on top of authority
    // (skip re-simulation if the server says we're fallen or paused)
    let simState: BikeState = { ...this.authority };
    if (!this.authority.fallen && !this.authority.paused) {
      const pending = this.controls.pending();
      pending.forEach((ctrl, i) => {
        // The newest control has only run for part of its tick on this phone so far.
        const dt = i === pending.length - 1 ? Math.min(this.sinceTrack, SIM_DT) : SIM_DT;
        simState = stepBike(simState, ctrl, dt);
      });
    }

    // Checkbox 5 — reconcile (lerp or snap)
    this.predicted = simState;
    this.reconcile();
  }

  // ------------------------------------------------------------------
  // Checkbox 5 — lerp / snap
  // ------------------------------------------------------------------

  private reconcile(): void {
    const dx = this.display.x - this.predicted.x;
    const dz = this.display.z - this.predicted.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    if (dist > SNAP_THRESHOLD || this.authority.fallen || this.authority.paused ||
        this.display.fallen || this.display.paused) {
      // large error, crash, or pause → snap immediately
      this.offset = { x: 0, z: 0, angle: 0 };
      this.display = { ...this.predicted };
      return;
    }
    // keep the drawn pose where it is and fade the difference out in advance()
    this.offset = { x: dx, z: dz, angle: wrap(this.display.angle - this.predicted.angle) };
    this.display = this.withOffset();
  }

  private withOffset(): BikeState {
    return {
      ...this.predicted,
      x: this.predicted.x + this.offset.x,
      z: this.predicted.z + this.offset.z,
      angle: this.predicted.angle + this.offset.angle,
    };
  }

  // ------------------------------------------------------------------
  // Checkbox 6 — stop when fallen / paused
  // ------------------------------------------------------------------

  /** External notification that the bike fell or the game paused. */
  setFallen(fallen: boolean): void {
    this.display.fallen = fallen;
    this.predicted.fallen = fallen;
  }

  setPaused(paused: boolean): void {
    this.display.paused = paused;
    this.predicted.paused = paused;
  }

  // ------------------------------------------------------------------
  // Accessors
  // ------------------------------------------------------------------

  /** The state to render on screen. */
  getDisplayState(): Readonly<BikeState> {
    return this.display;
  }

  /** How many controls are waiting for server acknowledgement. */
  get pendingControlCount(): number {
    return this.controls.length;
  }

  /** Reset everything (e.g. on reconnect). */
  reset(state?: BikeState): void {
    const s = state ?? defaultBikeState();
    this.display = { ...s };
    this.authority = { ...s };
    this.predicted = { ...s };
    this.offset = { x: 0, z: 0, angle: 0 };
    this.controls.clear();
  }
}

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------



function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
