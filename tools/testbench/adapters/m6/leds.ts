// M6-3, LED part and power estimate (Muhib): leds.cpp builds the real LED part of the board
// program (map, post processing, power limit, test patterns, output stage) and runs it at
// 60 frames per second. The colours it sends are shown by the board view (web/views/board.js).
//
// Params:  board.brightness (0.5), board.max_ma (2000), pattern (game), players (4), heavy_seg (12)
// Inputs:  board.brightness and board.max_ma (sliders, M1-5 list), pattern (select)
import type { Adapter } from "../../src/adapter.js";
import { programAdapter } from "./cpp.js";

export const LED_SOURCES = ["src/led/led_map.cpp", "src/led/post_process.cpp", "src/led/test_pattern.cpp", "src/led/output_stage.cpp", "src/sys/settings.cpp"];

export function createLeds(): Adapter {
  return programAdapter({
    name: "leds",
    sources: LED_SOURCES,
    inputLine(name, value) {
      if (name === "board.brightness" || name === "board.max_ma") return `${name} ${Number(value)}`;
      if (name === "pattern") return `pattern ${String(value)}`;
      return null;
    },
  });
}
