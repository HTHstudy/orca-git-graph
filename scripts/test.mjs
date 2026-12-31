// Runs test/*.test.mjs (or the files given) in JOBS (4) processes over one shared fixture
// repository. Everything the tests write goes in one folder, removed at the end.
// Not one process per file: macOS can take seconds to check each new `node` it starts.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const temp = mkdtempSync(join(tmpdir(), "gg-test-")), template = join(temp, "template");
const env = { ...process.env, TMPDIR: temp, GG_TEMPLATE: template };
const totals = { tests: 0, pass: 0, fail: 0 };
let failed = false;

function run(files) {
  const t0 = Date.now();
  return new Promise((done) => {
    const child = spawn(process.execPath, ["--test", "--test-isolation=none", "--test-reporter=spec", ...files], { cwd: root, env });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code) => {
      const counts = Object.keys(totals).map((k) => Number(new RegExp(`^ℹ ${k} (\\d+)`, "m").exec(out)?.[1] ?? NaN));
      Object.keys(totals).forEach((k, i) => { totals[k] += counts[i] || 0; });
      const ok = code === 0 && counts[0] > 0;
      if (!ok) { failed = true; console.log(out); }
      console.log(`${ok ? "✔" : "✖"} ${files.map((f) => f.replace(/^test\/|\.test\.mjs$/g, "")).join(" ")} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      done();
    });
  });
}

try {
  execFileSync("bash", [join(root, "scripts", "make-fixture.sh"), template], { stdio: "pipe", env });
  for (const repo of ["origin.git", "work/.git"]) rmSync(join(template, repo, "hooks"), { recursive: true, force: true });
  const files = process.argv.length > 2 ? process.argv.slice(2)
    : readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.mjs")).map((f) => join("test", f));
  // Deal them out evenly: the ones running git first, then the rest by size.
  const cost = (f) => (/actions-git|worker|difftab/.test(f) ? 1e6 : 0) + statSync(join(root, f)).size;
  const groups = Array.from({ length: Math.min(files.length, Number(process.env.JOBS) || 4) }, () => []);
  files.sort((a, b) => cost(b) - cost(a)).forEach((f, i) => groups[i % groups.length].push(f));
  await Promise.all(groups.map(run));
  console.log(`tests ${totals.tests} · pass ${totals.pass} · fail ${totals.fail}`);
  process.exitCode = failed ? 1 : 0;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
