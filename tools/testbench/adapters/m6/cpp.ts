// Shared by the C++ parts of M6 written for the bench (sensor.ts, leds.ts, Muhib):
//   buildCpp()      compiles a small program of this folder with the real firmware files
//   programAdapter() runs it, gives the page controls to it as lines on its standard input,
//                    reads its output lines (@metric / @event / @check / JSON) and, at Stop,
//                    writes "quit" so the program sends its last checks before it ends.
//
// The compiler is $CXX, else g++, c++ or clang++ (whichever is there). No make: the build
// is one compiler call, so it works the same on macOS, Linux and Windows (MinGW).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { Adapter, Ctx } from "../../src/adapter.js";
import { parseLine } from "../../src/record.js";
import { REPO_DIR } from "../../src/modules.js";
import type { Scenario } from "../../src/scenario.js";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const FIRMWARE = join(REPO_DIR, "M6-led-board", "firmware");
const BUILD = join(HERE, "build");
const EXE = process.platform === "win32" ? ".exe" : "";

let cxx: string | null | undefined;
/** The C++ compiler of this computer, or null. */
export function compiler(): string | null {
  if (cxx !== undefined) return cxx;
  const list = [process.env.CXX, "g++", "c++", "clang++"].filter((x): x is string => !!x);
  cxx = list.find((c) => spawnSync(c, ["--version"], { stdio: "ignore", shell: process.platform === "win32" }).status === 0) ?? null;
  return cxx;
}

/**
 * Builds adapters/m6/<name>.cpp with the given firmware sources (paths from the firmware
 * folder) into adapters/m6/build/. Builds again only when a file is newer than the program.
 */
export async function buildCpp(name: string, sources: string[], ctx: Ctx): Promise<string> {
  const cc = compiler();
  if (!cc) throw new Error("no C++ compiler (g++, c++ or clang++) on this computer");
  const main = join(HERE, `${name}.cpp`);
  const files = [main, ...sources.map((s) => join(FIRMWARE, s))];
  const exe = join(BUILD, name + EXE);
  const headers = [join(HERE, "bench_out.h"), ...files.map((f) => f.replace(/\.cpp$/, ".h")).filter(existsSync)];
  const newest = Math.max(...[...files, ...headers].map((f) => statSync(f).mtimeMs));
  if (existsSync(exe) && statSync(exe).mtimeMs >= newest) {
    ctx.emit({ kind: "check", name: "program builds with the firmware code", ok: true, detail: "built before, no file changed since" });
    return exe;
  }
  mkdirSync(BUILD, { recursive: true });
  const args = ["-std=c++17", "-O2", "-Wall", "-Wextra", "-o", exe, ...files];
  if (process.platform === "win32") args.push("-static"); // the MinGW runtime goes into the program
  ctx.emit({ kind: "log", text: `building ${name} (${cc}, ${files.length} files) …` });
  const code = await new Promise<number>((ok) => {
    const p = spawn(cc, args, { cwd: HERE });
    const log = (s: NodeJS.ReadableStream) => createInterface({ input: s }).on("line", (l) => ctx.emit({ kind: "log", text: `[c++] ${l}` }));
    log(p.stdout);
    log(p.stderr);
    p.on("error", (e) => {
      ctx.emit({ kind: "log", text: e.message });
      ok(-1);
    });
    p.on("exit", (c) => ok(c ?? -1));
  });
  ctx.emit({ kind: "check", name: "program builds with the firmware code", ok: code === 0, detail: code === 0 ? undefined : `compiler exit ${code}` });
  if (code !== 0) throw new Error(`building ${name} failed (see the log)`);
  return exe;
}

/** BENCH_<NAME> for every param, as commandAdapter does (board.max_ma → BENCH_BOARD_MAX_MA). */
export function benchEnv(s: Scenario): Record<string, string> {
  const env: Record<string, string> = { ...(process.env as Record<string, string>) };
  delete env.PORT;
  for (const [k, v] of Object.entries(s.params)) env[`BENCH_${k.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`] = String(v);
  return env;
}

export interface ProgramOptions {
  name: string; // adapters/m6/<name>.cpp
  sources: string[]; // firmware files to build with it
  /** A page control or script step → one line on the standard input (null: not for the program). */
  inputLine(name: string, value: unknown): string | null;
}

export function programAdapter(opts: ProgramOptions): Adapter {
  let ctx: Ctx;
  let child: ChildProcess | null = null;
  let ended: Promise<void> = Promise.resolve();
  let mod = "M6";
  return {
    async start(s, c) {
      ctx = c;
      mod = s.module;
      const exe = await buildCpp(opts.name, opts.sources, ctx);
      child = spawn(exe, [], { cwd: HERE, env: benchEnv(s), stdio: ["pipe", "pipe", "pipe"] });
      createInterface({ input: child.stdout! }).on("line", (l) => ctx.emit(parseLine(l, mod)));
      createInterface({ input: child.stderr! }).on("line", (l) => ctx.emit({ kind: "log", text: `[stderr] ${l}` }));
      ended = new Promise((ok) => {
        child!.on("error", (e) => {
          ctx.emit({ kind: "check", name: "program starts", ok: false, detail: e.message });
          ok();
          ctx.done();
        });
        child!.on("exit", (code) => {
          ctx.emit({ kind: "check", name: "program ends without error", ok: code === 0, detail: code === 0 ? undefined : `exit ${code}` });
          ok();
          ctx.done();
        });
      });
    },
    input(name, value) {
      const line = opts.inputLine(name, value);
      if (line !== null && child?.stdin?.writable) child.stdin.write(line + "\n");
    },
    async stop() {
      if (!child || child.exitCode !== null) return;
      // "quit": the program sends its last checks and ends by itself.
      if (child.stdin?.writable) child.stdin.write("quit\n");
      const t = setTimeout(() => child?.kill(), 1500);
      await ended;
      clearTimeout(t);
    },
  };
}
