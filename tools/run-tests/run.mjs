// Runs the existing tests of every module and shows, for each test scenario of the module report,
// what is given, what is expected and whether its tests passed. No test is written here: each
// suite is the module's own test command.
//
//   npm test                 every module
//   npm run test:m3          one module (m1 ... m6)
//   npm test -- m1 m4        some modules
//   npm test -- --detay      also every single test, as the test tool prints it
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENARIOS } from "./scenarios.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const WINDOWS = process.platform === "win32";
const TMP = mkdtempSync(join(tmpdir(), "cilgin-kurye-tests-"));

const useColor = process.stdout.isTTY || Boolean(process.env.FORCE_COLOR);
const paint = (code) => (text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const green = paint(32);
const red = paint(31);
const yellow = paint(33);
const gray = paint(90);
const bold = paint(1);
const cyan = paint(36);
const WIDTH = Math.max(80, Math.min(process.stdout.columns || 120, 170));

const args = process.argv.slice(2);
const detail = args.includes("--detay") || args.includes("--verbose");

// ---------- Suites: the module's own test commands ----------

const vitest = (dir, report) => ({ dir, kind: "vitest", report });
const nodeTest = (dir, report) => ({ dir, kind: "node", report });
const program = (id, dir, target, report) => ({ id, dir, kind: "checks", command: `make ${target}`, needs: ["make", "c++"], report });

const MODULES = {
  m1: { title: "M1 · Oyun sunucusu ve kurallar", suites: [{ name: "M1 testleri", ...vitest("M1-game-server", "286 test") }] },
  m2: { title: "M2 · Ağ ve senkronizasyon", suites: [{ name: "M2 testleri", ...vitest("M2-network", "213 test") }] },
  m3: { title: "M3 · Fizik, trafik ve yapay zekâ", suites: [{ name: "M3 testleri", ...vitest("M3-physics-traffic", "341 test") }] },
  m4: { title: "M4 · Oyuncu istemcisi ve 3D şehir", suites: [{ name: "M4 testleri", ...nodeTest("M4-player-client", "296 test") }] },
  m5: { title: "M5 · Admin paneli ve izleme", suites: [{ name: "M5 testleri", ...nodeTest("M5-admin-panel", "81 test") }] },
  m6: { title: "M6 · LED tahtası ve ESP32", suites: [
    { name: "Deprem, motorlar, sensör (C++)", ...program("quake", "M6-led-board/firmware/test", "test", "1958 kontrol") },
    { name: "Bağlantı ve protokol (C++)", ...program("link", "M6-led-board/firmware/test/link", "test", "123 kontrol") },
    { name: "LED haritası, çıkış, hareket (C++)", ...program("led", "M6-led-board/firmware/test/led", "test", "3227 + 187 kontrol") },
    { name: "Tahta programı ile gerçek M2", id: "itest", dir: "M6-led-board/firmware/test/link", kind: "itest", command: "make itest",
      needs: ["make", "c++"], install: ["M2-network"], report: "geçti" },
    { name: "Emülatörler", ...vitest("tools/emulators", "33 test") },
    { name: "LED haritası aracı", dir: ".", kind: "node", command: "node --test tools/make_led_map/make-led-map.test.mjs", report: "2 test" },
    { name: "Ortak belgeler (contracts)", dir: "tools/contracts", kind: "plain", command: "npm run check", report: "tamam" },
  ] },
};

const asked = args.filter((a) => !a.startsWith("--")).map((a) => a.toLowerCase());
const unknown = asked.filter((a) => !MODULES[a]);
if (unknown.length) {
  console.error(red(`Bilinmeyen modül: ${unknown.join(", ")}. Kullanılabilir: ${Object.keys(MODULES).join(", ")}`));
  process.exit(2);
}
const chosen = asked.length ? asked : Object.keys(MODULES);

// ---------- Running ----------

function exec(command, cwd, env = {}, echo = false, onLine = null) {
  return new Promise((done) => {
    const child = spawn(command, { cwd, shell: true, env: { ...process.env, FORCE_COLOR: "1", ...env } });
    let text = "";
    let partial = "";
    const take = (chunk) => {
      text += chunk.toString();
      if (echo) process.stdout.write(chunk);
      if (!onLine) return;
      const lines = (partial + chunk.toString()).split("\n");
      partial = lines.pop();
      for (const line of lines) onLine(line.replace(/\x1b\[[0-9;]*m/g, ""));
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("close", (code) => done({ code, text: text.replace(/\x1b\[[0-9;]*m/g, "") }));
    child.on("error", (error) => done({ code: 1, text: String(error) }));
  });
}

async function has(tool) {
  return (await exec(WINDOWS ? `where ${tool}` : `command -v ${tool}`, ROOT)).code === 0;
}

/** Installs the packages of a folder when one is missing, the way the demo launcher does. */
async function install(dir) {
  const full = join(ROOT, dir);
  if (!existsSync(join(full, "package.json"))) return true;
  const { dependencies = {}, devDependencies = {} } = JSON.parse(readFileSync(join(full, "package.json"), "utf8"));
  const names = Object.keys({ ...dependencies, ...devDependencies });
  if (names.every((name) => existsSync(join(full, "node_modules", name, "package.json")))) return true;
  const command = existsSync(join(full, "package-lock.json")) ? "npm ci" : "npm install";
  console.log(gray(`  ${dir}: paketler kuruluyor (${command})...`));
  return (await exec(`${command} --no-audit --no-fund`, full)).code === 0;
}

const unxml = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Single test results from the JUnit file of node --test. */
function readJunit(file) {
  if (!existsSync(file)) return null;
  const xml = readFileSync(file, "utf8");
  const tests = [];
  const suites = [];
  let open = null;
  const token = /<testsuite\s+name="([^"]*)"[^>]*?(\/?)>|<\/testsuite>|<testcase\s+name="([^"]*)"[^>]*?(\/?)>|<\/testcase>|<failure\b/g;
  for (const m of xml.matchAll(token)) {
    if (m[1] !== undefined) { if (m[2] !== "/") suites.push(unxml(m[1])); }
    else if (m[0] === "</testsuite>") suites.pop();
    else if (m[3] !== undefined) {
      const test = { file: "", name: [...suites, unxml(m[3])].join(" > "), ok: true };
      tests.push(test);
      open = m[4] === "/" ? null : test;
    } else if (m[0] === "</testcase>") open = null;
    else if (open) open.ok = false;
  }
  return tests;
}

/** Single test results from the JSON file of vitest. */
function readVitest(file, dir) {
  if (!existsSync(file)) return null;
  const data = JSON.parse(readFileSync(file, "utf8"));
  return data.testResults.flatMap((r) => r.assertionResults.map((a) => ({
    file: relative(join(ROOT, dir), r.name).replace(/\\/g, "/"),
    name: [...a.ancestorTitles, a.title].join(" > "),
    ok: a.status === "passed" || a.status === "skipped" || a.status === "pending",
  })));
}

/** A live line while a suite runs: how many tests are done, the time and the last test. */
class Progress {
  constructor(suite) {
    this.on = !detail && process.stdout.isTTY;
    this.total = Number(String(suite.report).match(/^\d+/)?.[0]) || 0;
    this.unit = suite.kind === "checks" ? "adım" : suite.kind === "itest" ? "kontrol" : "test";
    this.passed = 0;
    this.failed = 0;
    this.last = suite.kind === "itest" ? "tahta programı gerçek M2 sunucusuyla bağlanıyor, sunucu yeniden başlatılıyor…" : "başlıyor…";
    this.started = Date.now();
    this.frame = 0;
    this.groups = new Set();
    if (this.on) this.timer = setInterval(() => this.draw(), 100);
  }

  /** Reads one output line of the test tool. */
  line(text, kind) {
    let m;
    if (kind === "vitest" && (m = text.match(/^\s*([✓×])\s+(.+?)(?:\s+\d+ms)?\s*$/))) this.add(m[1] === "✓", m[2]);
    else if (kind === "node" && (m = text.match(/^\s*▶\s+(.+?)\s*$/))) this.groups.add(m[1]);
    else if (kind === "node" && (m = text.match(/^\s*([✔✖])\s+(.+?)\s+\([\d.]+ms\)\s*$/)) && !this.groups.has(m[2])) this.add(m[1] === "✔", m[2]);
    else if (kind === "checks" && (m = text.match(/^- (.+)$/))) this.add(true, m[1]);
    else if (kind === "itest" && (m = text.match(/^\s*(ok|FAIL|fail)\s+(.+)$/))) this.add(m[1] === "ok", m[2]);
  }

  add(ok, name) {
    if (ok) this.passed++; else this.failed++;
    this.last = name;
    this.draw();
  }

  draw() {
    if (!this.on) return;
    const spin = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[this.frame++ % 10];
    const done = this.passed + this.failed;
    const count = this.unit === "test" && this.total ? `${Math.min(done, this.total)}/${this.total}` : `${done}`;
    const head = `    ${spin} ${count} ${this.unit}${this.failed ? `, ${this.failed} kaldı` : ""} · ${seconds(Date.now() - this.started)} · `;
    const color = this.failed ? red : cyan;
    process.stdout.write(`\r\x1b[2K${color(head)}${gray(cut(this.last, WIDTH - len(head) - 1).trimEnd())}`);
  }

  stop() {
    clearInterval(this.timer);
    if (this.on) process.stdout.write("\r\x1b[2K");
  }
}

async function runSuite(suite, index) {
  const cwd = join(ROOT, suite.dir);
  const progress = new Progress(suite);
  const onLine = (line) => progress.line(line, suite.kind);
  try {
    if (suite.kind === "vitest") {
      const out = join(TMP, `vitest-${index}.json`);
      const { code, text } = await exec(`npm test -- --reporter=verbose --reporter=json --outputFile.json="${out}"`, cwd, {}, detail, onLine);
      return { code, text, tests: readVitest(out, suite.dir) };
    }
    if (suite.kind === "node") {
      const out = join(TMP, `node-${index}.xml`);
      const reporters = `--test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination="${out}"`;
      const env = { NODE_OPTIONS: [process.env.NODE_OPTIONS, reporters].filter(Boolean).join(" ") };
      const { code, text } = await exec(suite.command ?? "npm test", cwd, env, detail, onLine);
      return { code, text, tests: readJunit(out) };
    }
    const { code, text } = await exec(suite.command, cwd, {}, detail, onLine);
    return { code, text, tests: null };
  } finally {
    progress.stop();
  }
}

function checkCounts(text) {
  const all = [...text.matchAll(/(\d+) checks, (\d+) failed/g)];
  if (all.length === 0) return null;
  const failed = all.reduce((s, m) => s + Number(m[2]), 0);
  return { passed: all.reduce((s, m) => s + Number(m[1]), 0) - failed, failed };
}

// ---------- Printing ----------

const len = (s) => [...s].length;
const cut = (s, n) => (n <= 0 ? "" : len(s) <= n ? s + " ".repeat(n - len(s)) : [...s].slice(0, Math.max(0, n - 1)).join("") + "…");
const seconds = (ms) => `${(ms / 1000).toFixed(1)} sn`;
const rule = (c = "─") => gray(c.repeat(WIDTH));

/** One line per scenario: no, name, input ➜ expected, the tests behind it. */
function printScenarios(id, groups) {
  const list = SCENARIOS[id] ?? [];
  if (list.length === 0) return [];
  const nameW = 27;
  const countW = 12;
  const rest = WIDTH - (2 + 2 + 5 + nameW + 3 + 3 + countW + 2);
  const inputW = Math.floor(rest * 0.5);
  const expectW = rest - inputW;
  console.log();
  console.log(gray(`  ${" ".repeat(2)}${cut("No", 5)}${cut("Senaryo", nameW)} │ ${cut("Girdi", inputW)} ➜ ${cut("Beklenen çıktı", expectW)} ${cut("Testler", countW)}`));
  const results = [];
  for (const sc of list) {
    let status;
    let count;
    let failed = [];
    if (sc.suite) {
      const group = groups.find((g) => g.suite.id === sc.suite);
      status = !group || group.status === "skip" ? "skip" : group.status;
      count = group?.status === "skip" ? "atlandı" : "C++ program";
    } else {
      const all = groups.flatMap((g) => g.tests ?? []);
      const mine = all.filter((t) => sc.tests.some((r) => (!r.f || r.f.test(t.file)) && (!r.t || r.t.test(t.name))));
      failed = mine.filter((t) => !t.ok);
      const skipped = groups.some((g) => g.status === "skip");
      status = mine.length === 0 ? (skipped ? "skip" : "missing") : failed.length ? "fail" : "pass";
      count = mine.length === 0 ? "test yok" : failed.length ? `${failed.length}/${mine.length} kaldı` : `${mine.length} test`;
    }
    const mark = status === "pass" ? green("✔") : status === "fail" ? red("✘") : yellow("○");
    const color = status === "pass" ? green : status === "fail" ? red : yellow;
    console.log(`  ${mark} ${bold(cut(sc.no, 4))} ${cut(sc.name, nameW)} │ ${cut(sc.input, inputW)} ${gray("➜")} ${cut(sc.expect, expectW)} ${color(cut(count, countW))}`);
    for (const t of failed.slice(0, 5)) console.log(red(`        ✘ ${cut(`${t.file ? `${t.file} › ` : ""}${t.name}`, WIDTH - 10)}`));
    results.push({ module: id, ...sc, status });
  }
  return results;
}

// ---------- Main ----------

console.log();
console.log(bold(cyan("  Çılgın Kurye · otomatik testler")));
console.log(gray(`  Modüller: ${chosen.map((m) => m.toUpperCase()).join(", ")} · raporun test senaryoları, girdi ➜ beklenen çıktı${detail ? " · ayrıntılı" : ""}`));
console.log(rule("━"));

const groups = [];
const scenarioResults = [];
const started = Date.now();
let index = 0;
for (const id of chosen) {
  const module = MODULES[id];
  const mine = [];
  console.log();
  console.log(bold(`■ ${module.title}`));
  for (const suite of module.suites) {
    index++;
    const where = suite.dir === "." ? "depo kökü" : suite.dir;
    console.log(`  ${cyan("▶")} ${suite.name} ${gray(`· ${where}`)}`);
    const missing = [];
    for (const tool of suite.needs ?? []) if (!(await has(tool))) missing.push(tool);
    if (missing.length) {
      console.log(yellow(`    ○ atlandı: bu bilgisayarda ${missing.join(", ")} yok`));
      mine.push({ module: id, suite, status: "skip", note: `${missing.join(", ")} yok` });
      continue;
    }
    let ready = true;
    for (const dir of [suite.dir, ...(suite.install ?? [])]) ready = (await install(dir)) && ready;
    if (!ready) {
      console.log(red("    ✘ paketler kurulamadı (internet bağlantısını kontrol edin)"));
      mine.push({ module: id, suite, status: "fail", note: "paketler kurulamadı" });
      continue;
    }
    const t0 = Date.now();
    const { code, text, tests } = await runSuite(suite, index);
    const took = Date.now() - t0;
    let counts = null;
    let unit = "test";
    if (tests) counts = { passed: tests.filter((t) => t.ok).length, failed: tests.filter((t) => !t.ok).length };
    else if (suite.kind === "checks") { counts = checkCounts(text); unit = "kontrol"; }
    else if (suite.kind === "itest" && /integration ok/.test(text)) { counts = { passed: 1, failed: 0 }; unit = "bütünleşik deneme"; }
    const ok = code === 0 && (!counts || counts.failed === 0);
    const what = counts ? `${counts.passed} ${unit} geçti${counts.failed ? `, ${counts.failed} kaldı` : ""}` : ok ? "geçti" : "kaldı";
    console.log(ok ? `    ${green(`✔ ${what}`)} ${gray(`(${seconds(took)})`)}` : `    ${red(`✘ ${what}`)} ${gray(`(${seconds(took)}, çıkış kodu ${code})`)}`);
    if (!ok && !detail && !(tests && tests.some((t) => !t.ok))) {
      for (const line of text.trim().split("\n").slice(-15)) console.log(gray(`      ${line}`));
    }
    mine.push({ module: id, suite, status: ok ? "pass" : "fail", counts, unit, tests });
  }
  scenarioResults.push(...printScenarios(id, mine));
  groups.push(...mine);
}
rmSync(TMP, { recursive: true, force: true });

// ---------- Summary ----------

console.log();
console.log(rule("━"));
console.log(bold("  ÖZET"));
console.log(rule());
console.log(gray(`     ${cut("Modül", 7)}${cut("Test grubu", 38)}${cut("Sonuç", 28)}Raporda`));
for (const g of groups) {
  const mark = g.status === "pass" ? green("✔") : g.status === "skip" ? yellow("○") : red("✘");
  const color = g.status === "pass" ? green : g.status === "skip" ? yellow : red;
  const result = g.counts
    ? `${g.counts.passed}${g.counts.failed ? ` / ${g.counts.failed} kaldı` : ""} ${g.unit}`
    : g.status === "pass" ? "geçti" : g.status === "skip" ? `atlandı (${g.note})` : g.note ?? "kaldı";
  console.log(`  ${mark}  ${cut(g.module.toUpperCase(), 7)}${cut(g.suite.name, 38)}${color(cut(result, 28))}${gray(g.suite.report)}`);
}
console.log(rule());
const failedGroups = groups.filter((g) => g.status === "fail").length;
const skippedGroups = groups.filter((g) => g.status === "skip").length;
const tests = groups.reduce((s, g) => s + (g.counts && g.unit === "test" ? g.counts.passed : 0), 0);
const checks = groups.reduce((s, g) => s + (g.counts && g.unit === "kontrol" ? g.counts.passed : 0), 0);
const sPass = scenarioResults.filter((s) => s.status === "pass").length;
const sFail = scenarioResults.filter((s) => s.status === "fail").length;
const sOther = scenarioResults.length - sPass - sFail;
console.log(`  Senaryolar: ${green(`${sPass} geçti`)}${sFail ? `, ${red(`${sFail} kaldı`)}` : ""}${sOther ? `, ${yellow(`${sOther} çalışmadı`)}` : ""} / ${scenarioResults.length}`);
console.log(`  Testler:    ${tests} test${checks ? ` + ${checks} kontrol` : ""} · ${seconds(Date.now() - started)}`);
const bad = failedGroups > 0 || sFail > 0;
const line = `${groups.length - failedGroups - skippedGroups} grup geçti${failedGroups ? `, ${failedGroups} grup kaldı` : ""}${skippedGroups ? `, ${skippedGroups} grup atlandı` : ""}`;
console.log(bad ? `  ${bold(red("✘ BAŞARISIZ"))}  ${red(line)}` : `  ${bold(green("✔ HEPSİ GEÇTİ"))}  ${green(line)}`);
console.log();
process.exit(bad ? 1 : 0);
