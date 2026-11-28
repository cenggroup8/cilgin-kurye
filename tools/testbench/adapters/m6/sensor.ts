// M6-2, hit sensor and motors (Muhib): sensor.cpp builds the real hit detector and motor
// controller of the board program with the simulated board of the M6-2 tests and runs it.
// The page controls and the script steps go to the program as lines (sensor.cpp, top).
//
// Params:  hit_g (2.0), noise_g (0.01), bump_g (0), vib_duty (1.0), vib_ms (1500), seed (1)
// Inputs:  hit (button, value = zone 0–8), vibrate, link_lost, link_up (buttons),
//          noise_g and hit_g (sliders)
import type { Adapter } from "../../src/adapter.js";
import { programAdapter } from "./cpp.js";

export const SENSOR_SOURCES = ["src/quake/hit_detector.cpp", "src/quake/motor_controller.cpp", "src/quake/calibration.cpp"];

export function createSensor(): Adapter {
  return programAdapter({
    name: "sensor",
    sources: SENSOR_SOURCES,
    inputLine(name, value) {
      if (name === "hit") return `hit ${Math.round(Number(value ?? 4))}`;
      if (name === "vibrate" || name === "link_lost" || name === "link_up") return name;
      if (name === "noise_g") return `noise ${Number(value)}`;
      if (name === "hit_g") return `hit_g ${Number(value)}`;
      return null;
    },
  });
}
