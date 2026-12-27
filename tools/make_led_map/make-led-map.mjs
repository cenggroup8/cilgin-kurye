// LED map of the board (M6-3, plan #28 section 3.2 "LED haritası").
//
// Reads contracts/city_plan.json and M6-led-board/hardware/strip_layout.json (M6-5) and writes
//   M6-led-board/firmware/src/led/led_map_data.h   the table that goes into the build:
//                                                  for every LED its chain, its index in the
//                                                  chain, its road segment and place t on it
//                                                  (or its store), and its board place u, v
// Reads contracts/city_plan.json and tools/make_led_map/uncut_board.json and writes
//   M6-led-board/firmware/src/led/led_map_data_uncut.h   the same table for the board with
//                                                  uncut strips (6 horizontal and 6 vertical
//                                                  strips that cross), measured on the LEDs
//                                                  with tools/led_calibration. Build with
//                                                  -DM6_UNCUT_BOARD (pio run -e uncut).
//
// Run:   node tools/make_led_map/make-led-map.mjs          (writes the headers)
//        node tools/make_led_map/make-led-map.mjs --check  (fails if a header is old)
// Node.js 20 or newer, no packages. Edit the strip layout or the city plan, not the header.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
export const OUT = "M6-led-board/firmware/src/led/led_map_data.h";
export const OUT_UNCUT = "M6-led-board/firmware/src/led/led_map_data_uncut.h";
/** The same table for the board panel, which has its own copy of the drawing code. */
export const OUT_PANEL = "M6-led-board/panel/src/team/led/led_map_data_uncut.h";
export const CALIBRATION = "tools/make_led_map/uncut_board.json";

/** Checks the two inputs against each other and returns the LED table in chain order. */
export function buildMap(plan, layout) {
  const errors = [];
  const segments = new Map(plan.segments.map((s) => [s.id, s]));
  const stores = new Map(plan.stores.map((s) => [s.team, s]));
  const leds = [];
  const seenSegments = new Set();
  const seenStores = new Set();
  const segmentInfo = [];
  const chainLeds = [];

  layout.chains.forEach((chain, c) => {
    if (chain.id !== c) errors.push(`chain ${chain.name}: id ${chain.id} is not its place ${c}`);
    let next = 0;
    for (const piece of chain.pieces) {
      if (piece.first !== next) errors.push(`chain ${chain.name}: piece starts at ${piece.first}, expected ${next}`);
      if (piece.leds.length !== piece.count) errors.push(`chain ${chain.name}: piece at ${piece.first} has ${piece.leds.length} LEDs, count ${piece.count}`);
      const global = leds.length;
      if (piece.kind === "segment") {
        const seg = segments.get(piece.segment);
        if (!seg) errors.push(`unknown segment ${piece.segment}`);
        else if (seg.name !== piece.name) errors.push(`segment ${piece.segment} is ${seg.name} in the city plan, ${piece.name} in the strip layout`);
        if (seenSegments.has(piece.segment)) errors.push(`segment ${piece.segment} has two pieces`);
        seenSegments.add(piece.segment);
        if (piece.dir !== "a_to_b" && piece.dir !== "b_to_a") errors.push(`segment ${piece.segment}: bad dir ${piece.dir}`);
        const ts = piece.leds.map((l) => l.t);
        const rising = ts.every((t, i) => i === 0 || t > ts[i - 1]);
        const falling = ts.every((t, i) => i === 0 || t < ts[i - 1]);
        if ((piece.dir === "a_to_b" && !rising) || (piece.dir === "b_to_a" && !falling)) {
          errors.push(`segment ${piece.segment}: LED order does not follow ${piece.dir}`);
        }
        segmentInfo[piece.segment] = { first: global, count: piece.count, reversed: piece.dir === "b_to_a" };
        piece.leds.forEach((l, k) => {
          if (!(l.t > 0 && l.t < 1)) errors.push(`segment ${piece.segment}: LED ${k} has t ${l.t}, outside the road`);
          leds.push({ chain: c, index: piece.first + k, segment: piece.segment, store: -1, t: l.t, u: l.u, v: l.v });
        });
      } else if (piece.kind === "store") {
        if (!stores.has(piece.team)) errors.push(`unknown store of team ${piece.team}`);
        if (seenStores.has(piece.team)) errors.push(`store ${piece.team} has two pieces`);
        seenStores.add(piece.team);
        piece.leds.forEach((l, k) => {
          leds.push({ chain: c, index: piece.first + k, segment: -1, store: piece.team, t: 0, u: l.u, v: l.v });
        });
      } else {
        errors.push(`chain ${chain.name}: unknown piece kind ${piece.kind}`);
      }
      next += piece.count;
    }
    if (next !== chain.leds) errors.push(`chain ${chain.name}: ${next} LEDs in the pieces, ${chain.leds} in the header`);
    chainLeds.push(next);
  });

  for (const s of plan.segments) if (!seenSegments.has(s.id)) errors.push(`segment ${s.id} (${s.name}) has no LEDs`);
  for (const s of plan.stores) if (!seenStores.has(s.team)) errors.push(`store of team ${s.team} has no LEDs`);
  for (const l of leds) if (!(l.u >= 0 && l.u <= 1 && l.v >= 0 && l.v <= 1)) errors.push(`LED ${l.chain}:${l.index} is outside the board`);
  if (errors.length > 0) throw new Error(`LED map: ${errors.length} problem(s)\n  ${errors.join("\n  ")}`);
  return {
    leds,
    segmentInfo,
    chainLeds,
    planVersion: plan.version,
    inputs: `contracts/city_plan.json ${plan.version}, M6-led-board/hardware/strip_layout.json ${layout.version}`,
  };
}

/**
 * The LED table of the uncut board from a calibration of tools/led_calibration.
 *
 * Each strip runs through a whole row or column, so the roads are the LEDs between two
 * crossings. The two LEDs at a crossing (one of each strip) belong to no road; at the four
 * corner crossings they are the team stores. LEDs on a road are spread evenly between its
 * two crossings.
 */
export function buildUncutMap(plan, cal) {
  const errors = [];
  if (cal.format !== "cilgin-kurye-led-calibration" || cal.version !== 1) {
    throw new Error("LED map: not a calibration of tools/led_calibration (format version 1)");
  }
  const size = plan.world.size_m;
  const nodes = new Map(plan.nodes.map((n) => [n.id, n]));
  const lineCount = plan.grid.lines;
  const stripOf = (axis, line) => cal.strips.find((s) => s.axis === axis && s.line === line);
  const forward = (s) => s.dir === "east" || s.dir === "south";
  const geo = (s, i) => (forward(s) ? i - s.first : s.last - i);

  for (const axis of ["h", "v"]) {
    for (let line = 0; line < lineCount; line++) {
      const s = stripOf(axis, line);
      const name = `${axis}${line}`;
      if (!s) {
        errors.push(`no strip for ${name}`);
        continue;
      }
      if (s.chain !== (axis === "h" ? 0 : 1)) errors.push(`${name}: in chain ${s.chain}, rows go in chain 0 and columns in chain 1`);
      if (!["east", "west", "north", "south"].includes(s.dir) || (axis === "h") !== (s.dir === "east" || s.dir === "west")) {
        errors.push(`${name}: bad direction ${s.dir}`);
      }
      if (!(Number.isInteger(s.first) && Number.isInteger(s.last) && s.first <= s.last)) errors.push(`${name}: bad ends ${s.first}..${s.last}`);
      if (!Array.isArray(s.cross) || s.cross.length !== lineCount) {
        errors.push(`${name}: needs ${lineCount} crossings`);
        continue;
      }
      if (s.cross.some((i) => !(i >= s.first && i <= s.last))) errors.push(`${name}: a crossing is off the strip`);
      const g = s.cross.map((i) => geo(s, i));
      if (!g.every((v, k) => k === 0 || v > g[k - 1])) errors.push(`${name}: crossings do not follow the data direction ${s.dir}`);
    }
  }
  if (errors.length > 0) throw new Error(`LED map: ${errors.length} problem(s)\n  ${errors.join("\n  ")}`);

  const chainLeds = [0, 1].map((c) => Math.max(...cal.strips.filter((s) => s.chain === c).map((s) => s.last + 1)));
  const rows = chainLeds.map((n) => new Array(n).fill(null));
  const put = (c, i, row) => {
    if (rows[c][i]) errors.push(`chain ${"AB"[c]} LED ${i} is ${rows[c][i].what} and ${row.what}`);
    else rows[c][i] = row;
  };

  const segmentInfo = [];
  for (const seg of plan.segments) {
    const [axis, rs, cs] = seg.name.split("_");
    const r = Number(rs), c = Number(cs);
    const s = stripOf(axis, axis === "h" ? r : c);
    const a = nodes.get(seg.a), b = nodes.get(seg.b);
    if (!(a.x <= b.x && a.z <= b.z)) errors.push(`segment ${seg.id}: node a is not west or north of node b`);
    const k = axis === "h" ? c : r;  // crossing of node a on the strip
    const lo = Math.min(s.cross[k], s.cross[k + 1]) + 1;
    const hi = Math.max(s.cross[k], s.cross[k + 1]) - 1;
    const count = hi - lo + 1;
    if (count < 2) errors.push(`segment ${seg.id} (${seg.name}): ${count} LEDs between its crossings`);
    for (let i = lo; i <= hi; i++) {
      const t = ((forward(s) ? i - lo : hi - i) + 1) / (count + 1);
      put(s.chain, i, { what: seg.name, segment: seg.id, store: -1, t, u: (a.x + (b.x - a.x) * t) / size, v: (a.z + (b.z - a.z) * t) / size });
    }
    segmentInfo[seg.id] = { chain: s.chain, index: lo, count, reversed: !forward(s) };
  }

  const storeAt = new Map(plan.stores.map((s) => [s.node, s.team]));
  for (const n of plan.nodes) {
    const [, rs, cs] = n.name.split("_");
    const r = Number(rs), c = Number(cs);
    const store = storeAt.has(n.id) ? storeAt.get(n.id) : -1;
    const row = { what: n.name, segment: -1, store, t: 0, u: n.x / size, v: n.z / size };
    put(0, stripOf("h", r).cross[c], row);
    put(1, stripOf("v", c).cross[r], { ...row });
  }

  // LEDs beyond the last crossing of a strip: dark, placed one more step along the strip.
  for (const s of cal.strips) {
    for (let i = s.first; i <= s.last; i++) {
      if (rows[s.chain][i]) continue;
      const g = s.cross.map((x) => geo(s, x)), j = geo(s, i);
      const k = j < g[0] ? 0 : lineCount - 2;
      const p = k + (j - g[k]) / (g[k + 1] - g[k]);  // in crossings from the west / north end
      const along = (p * plan.grid.pitch_m) / size, line = (s.line * plan.grid.pitch_m) / size;
      const [u, v] = s.axis === "h" ? [along, line] : [line, along];
      rows[s.chain][i] = { what: `${s.axis}${s.line} end`, segment: -1, store: -1, t: 0, u: Math.min(1, Math.max(0, u)), v: Math.min(1, Math.max(0, v)) };
    }
  }
  rows.forEach((list, c) => list.forEach((row, i) => { if (!row) errors.push(`chain ${"AB"[c]} LED ${i} is on no strip`); }));
  if (errors.length > 0) throw new Error(`LED map: ${errors.length} problem(s)\n  ${errors.join("\n  ")}`);

  const leds = [];
  rows.forEach((list, c) => list.forEach((row, i) => leds.push({ chain: c, index: i, segment: row.segment, store: row.store, t: row.t, u: row.u, v: row.v })));
  const start = [0, chainLeds[0]];
  return {
    leds,
    segmentInfo: segmentInfo.map((s) => ({ first: start[s.chain] + s.index, count: s.count, reversed: s.reversed })),
    chainLeds,
    planVersion: plan.version,
    inputs: `contracts/city_plan.json ${plan.version}, ${CALIBRATION} (measured ${cal.created})`,
    notes: [
      "Uncut board: the strips run through whole rows and columns and cross each other.",
      "LEDs at a crossing have segment -1; at the four corners they are the stores (store 0-3).",
    ],
  };
}

const q16 = (x) => Math.min(65535, Math.max(0, Math.round(x * 65535)));
const q8 = (x) => Math.min(255, Math.max(0, Math.round(x * 255)));

/** The C++ header. Numbers are stored small: t in 1/255, u and v in 1/65535 of the board. */
export function renderHeader(map) {
  const lines = [];
  lines.push("// GENERATED by tools/make_led_map/make-led-map.mjs (M6-3). Do not edit.");
  lines.push(`// Inputs: ${map.inputs}.`);
  for (const note of map.notes ?? []) lines.push(`// ${note}`);
  lines.push("#pragma once");
  lines.push("#include <cstdint>");
  lines.push("");
  lines.push("namespace led {");
  lines.push("namespace mapdata {");
  lines.push("");
  lines.push(`constexpr const char* kPlanVersion = "${map.planVersion}";`);
  lines.push(`constexpr uint16_t kLedCount = ${map.leds.length};`);
  lines.push(`constexpr uint8_t kChainCount = ${map.chainLeds.length};`);
  lines.push(`constexpr uint16_t kChainLeds[kChainCount] = {${map.chainLeds.join(", ")}};`);
  lines.push(`constexpr uint8_t kSegmentCount = ${map.segmentInfo.length};`);
  lines.push("");
  lines.push("/** One LED, in chain order: chain A first, then chain B. */");
  lines.push("struct LedRow {");
  lines.push("  uint8_t chain;     // 0 = A, 1 = B");
  lines.push("  uint16_t index;    // index in its chain");
  lines.push("  int8_t segment;    // road segment 0-59, or -1 for a store LED");
  lines.push("  int8_t store;      // team 0-3 of a store LED, or -1");
  lines.push("  uint8_t t;         // place on the segment from node a (0) to node b (255)");
  lines.push("  uint16_t u, v;     // board place, 0-65535 = 0-1, east and south");
  lines.push("};");
  lines.push("");
  lines.push("constexpr LedRow kLeds[kLedCount] = {");
  for (const l of map.leds) {
    lines.push(`    {${l.chain}, ${l.index}, ${l.segment}, ${l.store}, ${q8(l.t)}, ${q16(l.u)}, ${q16(l.v)}},`);
  }
  lines.push("};");
  lines.push("");
  lines.push("/** The LEDs of one road segment: `count` LEDs from `first` (index in kLeds). */");
  lines.push("struct SegmentRow {");
  lines.push("  uint16_t first;");
  lines.push("  uint8_t count;");
  lines.push("  bool reversed;     // true: the LED index grows from node b to node a");
  lines.push("};");
  lines.push("");
  lines.push("constexpr SegmentRow kSegments[kSegmentCount] = {");
  map.segmentInfo.forEach((s) => lines.push(`    {${s.first}, ${s.count}, ${s.reversed}},`));
  lines.push("};");
  lines.push("");
  lines.push("}  // namespace mapdata");
  lines.push("}  // namespace led");
  lines.push("");
  return lines.join("\n");
}

function main() {
  const read = (p) => JSON.parse(readFileSync(root + p, "utf8"));
  const plan = read("contracts/city_plan.json");
  const uncut = renderHeader(buildUncutMap(plan, read(CALIBRATION)));
  const outputs = [
    [OUT, renderHeader(buildMap(plan, read("M6-led-board/hardware/strip_layout.json")))],
    [OUT_UNCUT, uncut],
    [OUT_PANEL, uncut],
  ];
  if (process.argv.includes("--check")) {
    let old = false;
    for (const [out, header] of outputs) {
      let text = "";
      try {
        text = readFileSync(root + out, "utf8");
      } catch {
        // missing counts as old
      }
      if (text.replace(/\r\n/g, "\n") !== header) {
        console.error(`${out} is old. Run: node tools/make_led_map/make-led-map.mjs`);
        old = true;
      } else {
        console.log(`${out} is up to date.`);
      }
    }
    if (old) process.exit(1);
    return;
  }
  for (const [out, header] of outputs) {
    writeFileSync(root + out, header);
    console.log(`Wrote ${out}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
