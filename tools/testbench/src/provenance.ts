// Where the data of a run comes from: the files it uses, each with its role, the last commit
// that changed it, a short hash of its content and a link to it on GitHub. Shown on the page
// ("Veriler nereden geliyor?") and saved at the top of every run file, so anyone can check
// that the input and the code were the ones in the repository.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { BENCH_DIR, REPO_DIR } from "./modules.js";
import type { Scenario, Source } from "./scenario.js";

export interface SourceInfo extends Omit<Source, "role"> {
  role: Source["role"] | "scenario" | "adapter";
  exists: boolean;
  lines: number | null;
  sha256: string | null; // first 12 hex digits of the content hash
  commit: string | null; // last commit that changed the file: "abc1234 2026-11-28 Name"
  changed: boolean; // has changes that are not committed
  url: string | null;
}
export interface Provenance {
  commit: string | null; // HEAD of the repository
  branch: string | null;
  dirty: boolean;
  repo: string | null;
  sources: SourceInfo[];
}

const git = (args: string[]) => {
  const r = spawnSync("git", args, { cwd: REPO_DIR, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
};

// One git call takes about 80 ms on Windows and the scenarios share many files, so the answers
// are kept: the state of the repository (HEAD, status) for 2 s, the last commit of a file for as
// long as HEAD stays the same (the key has HEAD in it).
const kept = new Map<string, { at: number; value: string | null }>();
function gitKept(args: string[], ms: number, key = args.join("\0")): string | null {
  const k = kept.get(key);
  if (k && Date.now() - k.at < ms) return k.value;
  const value = git(args);
  kept.set(key, { at: Date.now(), value });
  return value;
}

function repoUrl(): string | null {
  const u = gitKept(["remote", "get-url", "origin"], Infinity);
  if (!u) return null;
  const m = u.match(/github\.com[:/](.+?)(\.git)?$/);
  return m ? `https://github.com/${m[1]}` : null;
}

/** The files of a scenario: its own sources, its files list, the scenario file and the adapter. */
export function sourcesOf(s: Scenario): { file: string; role: SourceInfo["role"]; note?: string }[] {
  const list: { file: string; role: SourceInfo["role"]; note?: string }[] = [...s.sources];
  for (const f of s.files) list.push({ file: f, role: "code" });
  // Paths with "/" also on Windows: they go to git and into GitHub links.
  const rel = (p: string) => relative(REPO_DIR, p).split(sep).join("/");
  list.push({ file: rel(s.file), role: "scenario" });
  if (!s.run) {
    const a = join(BENCH_DIR, "adapters", s.id);
    // index.ts, and the file of the part the scenario chooses (M6: link.ts, sensor.ts, leds.ts)
    const part = typeof s.params.part === "string" ? [`${s.params.part}.ts`] : [];
    for (const f of ["index.ts", ...part]) {
      if (existsSync(join(a, f))) list.push({ file: rel(join(a, f)), role: "adapter" });
    }
  }
  const seen = new Set<string>();
  return list.filter((x) => (seen.has(x.file) ? false : (seen.add(x.file), true)));
}

export function provenance(s: Scenario): Provenance {
  const head = gitKept(["rev-parse", "HEAD"], 2000);
  const repo = repoUrl();
  const status = gitKept(["status", "--porcelain"], 2000) ?? "";
  const changedFiles = new Set(status.split("\n").filter(Boolean).map((l) => l.slice(3)));
  const changedPrefix = [...changedFiles].filter((f) => f.endsWith("/"));
  const sources: SourceInfo[] = sourcesOf(s).map((x) => {
    const p = join(REPO_DIR, x.file);
    const exists = existsSync(p);
    const isDir = exists && statSync(p).isDirectory();
    const body = exists && !isDir ? readFileSync(p) : null;
    const commit = exists ? gitKept(["log", "-1", "--format=%h %as %an", "--", x.file], Infinity, `${head}\0${x.file}`) || null : null;
    const changed = changedFiles.has(x.file) || changedPrefix.some((d) => x.file.startsWith(d));
    return {
      ...x,
      exists,
      lines: body ? body.toString("utf8").split("\n").length : null,
      sha256: body ? createHash("sha256").update(body).digest("hex").slice(0, 12) : isDir ? git(["rev-parse", "--short=12", `HEAD:${x.file.replace(/\/$/, "")}`]) : null,
      commit,
      changed,
      url: exists && repo && head && commit && !changed ? `${repo}/${isDir ? "tree" : "blob"}/${head}/${x.file.split("/").map(encodeURIComponent).join("/")}` : null,
    };
  });
  return { commit: head ? head.slice(0, 7) : null, branch: gitKept(["rev-parse", "--abbrev-ref", "HEAD"], 2000), dirty: status.length > 0, repo, sources };
}
